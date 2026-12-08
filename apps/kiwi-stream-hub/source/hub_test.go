package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// ---- YouTube(偽サーバー) ----

const fakeLivePage = `<html><head><link rel="canonical" href="https://www.youtube.com/watch?v=ABCDEFGHIJK"></head>
<script>var ytInitialPlayerResponse = {"videoDetails":{"isLive":true,"isLiveContent":true}};</script></html>`

const fakeChatPage = `<html><script>ytcfg.set({"INNERTUBE_API_KEY":"KEY123","INNERTUBE_CONTEXT_CLIENT_VERSION":"2.20261201.01.00"});</script>
<script>window["ytInitialData"] = {"contents":{"liveChatRenderer":{"continuations":[{"invalidationContinuationData":{"continuation":"CONT1","timeoutMs":1000}}],
"actions":[{"addChatItemAction":{"item":{"liveChatTextMessageRenderer":{"id":"m0","authorName":{"simpleText":"最初の人"},
"message":{"runs":[{"text":"こんばんは"}]},"timestampUsec":"1733300000000000","authorPhoto":{"thumbnails":[{"url":"//yt3.ggpht.com/a.jpg"}]}}}}}]}}};</script></html>`

func fakeYouTube(t *testing.T, polls *int, mu *sync.Mutex) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/@kiwi_dori/live":
			io.WriteString(w, fakeLivePage)
		case r.URL.Path == "/live_chat":
			if r.URL.Query().Get("v") != "ABCDEFGHIJK" {
				t.Errorf("unexpected video %s", r.URL.Query().Get("v"))
			}
			io.WriteString(w, fakeChatPage)
		case r.URL.Path == "/youtubei/v1/live_chat/get_live_chat":
			var body map[string]any
			json.NewDecoder(r.Body).Decode(&body)
			if r.URL.Query().Get("key") != "KEY123" {
				t.Errorf("api key not sent")
			}
			if digStr(body, "context", "client", "clientVersion") != "2.20261201.01.00" {
				t.Errorf("client version not sent: %v", body)
			}
			mu.Lock()
			*polls++
			n := *polls
			mu.Unlock()
			cont := fmt.Sprintf("CONT%d", n+1)
			if digStr(body, "continuation") != fmt.Sprintf("CONT%d", n) {
				t.Errorf("continuation mismatch: got %v want CONT%d", body["continuation"], n)
			}
			var acts string
			if n == 1 {
				acts = `[
{"addChatItemAction":{"item":{"liveChatTextMessageRenderer":{"id":"m1","authorName":{"simpleText":"視聴者A"},
 "authorBadges":[{"liveChatAuthorBadgeRenderer":{"icon":{"iconType":"MODERATOR"}}}],
 "message":{"runs":[{"text":"うまい！"},{"emoji":{"emojiId":"UCxx/abc","shortcuts":[":kiwi:"],"isCustomEmoji":true,"image":{"thumbnails":[{"url":"https://yt3.ggpht.com/emoji.png"}]}}},{"emoji":{"emojiId":"😀","shortcuts":[":grinning:"]}}]},
 "timestampUsec":"1733300001000000"}}}},
{"addChatItemAction":{"item":{"liveChatPaidMessageRenderer":{"id":"p1","authorName":{"simpleText":"スパチャの人"},
 "purchaseAmountText":{"simpleText":"￥500"},"message":{"runs":[{"text":"がんばれ"}]},"timestampUsec":"1733300002000000"}}}},
{"addChatItemAction":{"item":{"liveChatTextMessageRenderer":{"id":"m0","authorName":{"simpleText":"最初の人"},"message":{"runs":[{"text":"こんばんは"}]}}}}},
{"markChatItemAsDeletedAction":{}}
]`
			} else {
				acts = `[]`
			}
			fmt.Fprintf(w, `{"continuationContents":{"liveChatContinuation":{"continuations":[{"invalidationContinuationData":{"continuation":"%s","timeoutMs":100}}],"actions":%s}}}`, cont, acts)
		default:
			http.NotFound(w, r)
		}
	}))
}

func collect(hub *Hub) (chan []byte, func() []ChatMsg) {
	ch, _ := hub.Subscribe()
	var mu sync.Mutex
	var got []ChatMsg
	go func() {
		for b := range ch {
			var m ChatMsg
			if json.Unmarshal(b, &m) == nil && m.Type == "chat" {
				mu.Lock()
				got = append(got, m)
				mu.Unlock()
			}
		}
	}()
	return ch, func() []ChatMsg { mu.Lock(); defer mu.Unlock(); return append([]ChatMsg(nil), got...) }
}

func TestYouTubeFlow(t *testing.T) {
	var polls int
	var mu sync.Mutex
	srv := fakeYouTube(t, &polls, &mu)
	defer srv.Close()
	youtubeBase = srv.URL

	hub := NewHub()
	_, got := collect(hub)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var lastStatus SourceStatus
	var smu sync.Mutex
	go runYouTube(ctx, Config{YouTubeHandle: "@kiwi_dori"}, hub, func(s SourceStatus) { smu.Lock(); lastStatus = s; smu.Unlock() })

	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) && len(got()) < 3 {
		time.Sleep(50 * time.Millisecond)
	}
	msgs := got()
	if len(msgs) != 3 {
		t.Fatalf("want 3 messages (dup removed), got %d: %+v", len(msgs), msgs)
	}
	if msgs[0].Name != "最初の人" || msgs[0].Photo != "https://yt3.ggpht.com/a.jpg" {
		t.Errorf("initial msg wrong: %+v", msgs[0])
	}
	a := msgs[1]
	if a.Name != "視聴者A" || len(a.Badges) != 1 || a.Badges[0] != "moderator" {
		t.Errorf("badge wrong: %+v", a)
	}
	if len(a.Parts) != 3 || a.Parts[1].T != "img" || a.Parts[1].Alt != ":kiwi:" || a.Parts[2].V != "😀" {
		t.Errorf("parts wrong: %+v", a.Parts)
	}
	if msgs[2].Kind != "paid" || msgs[2].Paid != "￥500" {
		t.Errorf("paid wrong: %+v", msgs[2])
	}
	smu.Lock()
	if lastStatus.State != "live" || lastStatus.Target != "ABCDEFGHIJK" {
		t.Errorf("status: %+v", lastStatus)
	}
	smu.Unlock()
}

func TestFindLiveNotLive(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, `<link rel="canonical" href="https://www.youtube.com/watch?v=ZZZZZZZZZZZ"> "isLiveContent":true "isLive":false`)
	}))
	defer srv.Close()
	youtubeBase = srv.URL
	id, err := findLiveVideoID(context.Background(), "@x")
	if err != nil || id != "" {
		t.Fatalf("archive should not count as live: %q %v", id, err)
	}
}

// ---- Twitch(偽IRCサーバー) ----

func TestTwitchFlow(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	twitchAddr = ln.Addr().String()
	twitchUseTLS = false

	gotPong := make(chan bool, 1)
	go func() {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		r := bufio.NewReader(c)
		joined := false
		for !joined {
			l, err := r.ReadString('\n')
			if err != nil {
				return
			}
			if strings.HasPrefix(l, "JOIN #kiwi_dori") {
				joined = true
			}
		}
		fmt.Fprint(c, ":justinfan!justinfan@justinfan.tmi.twitch.tv JOIN #kiwi_dori\r\n")
		fmt.Fprint(c, "PING :tmi.twitch.tv\r\n")
		fmt.Fprint(c, `@badges=moderator/1,subscriber/12;color=#FF4500;display-name=ツイッチ太郎;emotes=25:6-10;id=tw1;tmi-sent-ts=1733300003000 :taro!taro@taro.tmi.twitch.tv PRIVMSG #kiwi_dori :こんにちは Kappa よろしく`+"\r\n")
		fmt.Fprint(c, `@bits=100;color=;display-name=Bitter;emotes=;id=tw2 :bitter!bitter@bitter.tmi.twitch.tv PRIVMSG #kiwi_dori :cheer100 ナイス`+"\r\n")
		fmt.Fprint(c, `@display-name=Raider;id=tw3;msg-id=raid;system-msg=5\sraiders\sfrom\sRaider\shave\sjoined! :tmi.twitch.tv USERNOTICE #kiwi_dori`+"\r\n")
		for {
			l, err := r.ReadString('\n')
			if err != nil {
				return
			}
			if strings.HasPrefix(l, "PONG :tmi.twitch.tv") {
				gotPong <- true
			}
		}
	}()

	hub := NewHub()
	_, got := collect(hub)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go runTwitch(ctx, Config{TwitchChannel: "kiwi_dori"}, hub, func(SourceStatus) {})

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) && len(got()) < 3 {
		time.Sleep(30 * time.Millisecond)
	}
	msgs := got()
	if len(msgs) != 3 {
		t.Fatalf("want 3, got %d %+v", len(msgs), msgs)
	}
	m := msgs[0]
	if m.Name != "ツイッチ太郎" || m.Color != "#FF4500" || m.Src != "tw" {
		t.Errorf("tw msg: %+v", m)
	}
	if len(m.Parts) != 3 || m.Parts[0].V != "こんにちは " || m.Parts[1].Alt != "Kappa" || m.Parts[2].V != " よろしく" {
		t.Errorf("emote split wrong: %+v", m.Parts)
	}
	if strings.Join(m.Badges, ",") != "moderator,member" {
		t.Errorf("badges: %v", m.Badges)
	}
	if msgs[1].Kind != "paid" || msgs[1].Paid != "100 ビッツ" {
		t.Errorf("bits: %+v", msgs[1])
	}
	if msgs[2].Kind != "system" || !strings.Contains(msgs[2].Parts[0].V, "5 raiders") {
		t.Errorf("raid: %+v", msgs[2])
	}
	select {
	case <-gotPong:
	case <-time.After(2 * time.Second):
		t.Error("no PONG")
	}
}

// ---- HTTP API とTwitch指示ファイル ----

func TestAPIAndCommands(t *testing.T) {
	dir := t.TempDir()
	app := &App{dir: dir, cfgPath: filepath.Join(dir, "cfg.json"), hub: NewHub(), cfg: Config{Port: 18765}}
	h := app.routes()

	do := func(method, path, body string, hdr map[string]string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "http://127.0.0.1:18765"+path, strings.NewReader(body))
		for k, v := range hdr {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	ok := map[string]string{"X-Kiwi-Hub": "1", "Content-Type": "application/json"}

	if r := do("GET", "/", "", nil); r.Code != 200 || !strings.Contains(r.Body.String(), "配信まとめパネル") {
		t.Fatalf("panel not served: %d", r.Code)
	}
	// ヘッダー無し・他のサイトからは拒否
	if r := do("POST", "/api/twitch", `{"action":"start"}`, nil); r.Code != 403 {
		t.Errorf("no header should be 403, got %d", r.Code)
	}
	if r := do("POST", "/api/twitch", `{"action":"start"}`, map[string]string{"X-Kiwi-Hub": "1", "Origin": "https://evil.example"}); r.Code != 403 {
		t.Errorf("foreign origin should be 403, got %d", r.Code)
	}
	if r := do("POST", "/api/twitch", `{"action":"rm -rf"}`, ok); r.Code != 400 {
		t.Errorf("bad action should be 400, got %d", r.Code)
	}
	if r := do("POST", "/api/twitch", `{"action":"setKey","key":"live_123_abcd"}`, ok); r.Code != 200 {
		t.Fatalf("setKey: %d %s", r.Code, r.Body.String())
	}
	if r := do("POST", "/api/twitch", `{"action":"start"}`, ok); r.Code != 200 {
		t.Fatalf("start: %d", r.Code)
	}
	b, err := os.ReadFile(filepath.Join(dir, "twitch_cmd.json"))
	if err != nil {
		t.Fatal(err)
	}
	var f struct{ Cmds []twitchCmdEntry }
	json.Unmarshal(b, &f)
	if len(f.Cmds) != 2 || f.Cmds[0].Key != "live_123_abcd" || f.Cmds[1].Action != "start" || f.Cmds[1].ID <= f.Cmds[0].ID {
		t.Fatalf("queue wrong: %s", b)
	}
	// スクリプトが1件目まで処理した → キー入りの指示が消える
	pruneTwitchCommands(dir, f.Cmds[0].ID)
	b, _ = os.ReadFile(filepath.Join(dir, "twitch_cmd.json"))
	if strings.Contains(string(b), "live_123_abcd") || !strings.Contains(string(b), "start") {
		t.Fatalf("prune failed: %s", b)
	}
	pruneTwitchCommands(dir, f.Cmds[1].ID)
	if _, err := os.Stat(filepath.Join(dir, "twitch_cmd.json")); !os.IsNotExist(err) {
		t.Fatalf("file should be removed when queue empty")
	}

	// 設定の保存
	if r := do("POST", "/api/config", `{"youtube_handle":"kiwi_dori","youtube_video_id":"https://www.youtube.com/live/adTvw53paf8?si=x","twitch_channel":"#Kiwi_Dori"}`, ok); r.Code != 200 {
		t.Fatalf("config: %d", r.Code)
	}
	app.mu.Lock()
	c := app.cfg
	app.mu.Unlock()
	if c.YouTubeHandle != "@kiwi_dori" || c.YouTubeVideoID != "adTvw53paf8" || c.TwitchChannel != "kiwi_dori" {
		t.Fatalf("config normalize: %+v", c)
	}
	app.cancel()

	// Luaの状態ファイル
	os.WriteFile(filepath.Join(dir, "twitch_status.json"), []byte(`{"active":true,"has_key":true,"key_tail":"abcd","last_cmd_id":5}`), 0o644)
	st := readTwitchOutStatus(dir)
	if st["active"] != true || st["script"] != true {
		t.Fatalf("status: %v", st)
	}
}

func TestOverlayOnlyReadOnly(t *testing.T) {
	app := &App{dir: t.TempDir(), hub: NewHub(), cfg: Config{Port: 18765, OverlayPort: 18766}}
	h := app.overlayHandler()
	for _, p := range []string{"/api/twitch", "/api/config", "/api/open", "/events", "/api/status", "/panel.html"} {
		req := httptest.NewRequest("POST", "http://192.0.2.10:18766"+p, strings.NewReader(`{"action":"start"}`))
		req.Header.Set("X-Kiwi-Hub", "1")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != 404 {
			t.Errorf("%s should be 404 on overlay port, got %d", p, rec.Code)
		}
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "http://192.0.2.10:18766/overlay", nil))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "/overlay/events") {
		t.Fatalf("overlay page: %d", rec.Code)
	}
}

func TestXCommandsAndOpen(t *testing.T) {
	dir := t.TempDir()
	app := &App{dir: dir, cfgPath: filepath.Join(dir, "cfg.json"), hub: NewHub(), cfg: Config{Port: 18765}}
	h := app.routes()
	do := func(path, body string, hdr map[string]string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "http://127.0.0.1:18765"+path, strings.NewReader(body))
		for k, v := range hdr {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	ok := map[string]string{"X-Kiwi-Hub": "1", "Content-Type": "application/json"}

	for _, bad := range []string{
		`{"action":"xSetServer","key":"https://evil.example/x"}`,
		`{"action":"xSetServer","key":"rtmps://a b/x"}`,
		`{"action":"xSetServer","key":""}`,
		`{"action":"xSetKey","key":"   "}`,
	} {
		if r := do("/api/twitch", bad, ok); r.Code != 400 {
			t.Errorf("%s should be 400, got %d", bad, r.Code)
		}
	}
	for _, good := range []string{
		`{"action":"xSetServer","key":" rtmps://jp.pscp.tv:443/x "}`,
		`{"action":"xSetKey","key":"xkey_9999"}`,
		`{"action":"xStart"}`,
		`{"action":"xStop"}`,
	} {
		if r := do("/api/twitch", good, ok); r.Code != 200 {
			t.Fatalf("%s: %d %s", good, r.Code, r.Body.String())
		}
	}
	b, _ := os.ReadFile(filepath.Join(dir, "twitch_cmd.json"))
	var f struct{ Cmds []twitchCmdEntry }
	json.Unmarshal(b, &f)
	if len(f.Cmds) < 4 {
		t.Fatalf("queue: %s", b)
	}
	n := len(f.Cmds)
	if f.Cmds[n-4].Action != "xSetServer" || f.Cmds[n-4].Key != "rtmps://jp.pscp.tv:443/x" || f.Cmds[n-3].Key != "xkey_9999" || f.Cmds[n-1].Action != "xStop" {
		t.Fatalf("x queue wrong: %s", b)
	}
	// 他のサイトから X の開始はできない
	if r := do("/api/twitch", `{"action":"xStart"}`, map[string]string{"X-Kiwi-Hub": "1", "Origin": "https://evil.example"}); r.Code != 403 {
		t.Errorf("foreign xStart should be 403")
	}

	// ブラウザで開く: 決まった先だけ
	var openedURLs []string
	openBrowserFn = func(u string) error { openedURLs = append(openedURLs, u); return nil }
	defer func() { openBrowserFn = openBrowser }()
	if r := do("/api/open", `{"target":"xLiveStudio"}`, ok); r.Code != 200 || len(openedURLs) != 1 || openedURLs[0] != "https://studio.x.com/live" {
		t.Fatalf("open: %d %v", r.Code, openedURLs)
	}
	if r := do("/api/open", `{"target":"https://evil.example"}`, ok); r.Code != 400 {
		t.Errorf("open arbitrary should be 400")
	}
	if r := do("/api/open", `{"target":"xLiveStudio"}`, nil); r.Code != 403 {
		t.Errorf("open without header should be 403")
	}
	if len(openedURLs) != 1 {
		t.Errorf("should not open more: %v", openedURLs)
	}

	// x_ の状態は twitch_out にそのまま入る
	os.WriteFile(filepath.Join(dir, "twitch_status.json"), []byte(`{"active":false,"x_active":true,"x_key_tail":"9999","x_server_host":"jp.pscp.tv:443"}`), 0o644)
	st := readTwitchOutStatus(dir)
	if st["x_active"] != true || st["x_server_host"] != "jp.pscp.tv:443" {
		t.Fatalf("x status: %v", st)
	}
}
