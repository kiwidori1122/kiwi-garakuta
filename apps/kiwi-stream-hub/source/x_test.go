package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// 公式ドキュメントのフィールド名に合わせた偽の X API
type fakeX struct {
	mu           sync.Mutex
	subs         []map[string]any
	subAuth      []string
	streamCh     chan string
	streams      int
	tokenReqs    []url.Values
	refreshN     int
	streamStatus int
	t            *testing.T
}

func newFakeX(t *testing.T) (*fakeX, *httptest.Server) {
	f := &fakeX{streamCh: make(chan string, 100), t: t, streamStatus: 200}
	mux := http.NewServeMux()
	mux.HandleFunc("/2/oauth2/token", func(w http.ResponseWriter, r *http.Request) {
		r.ParseForm()
		f.mu.Lock()
		f.tokenReqs = append(f.tokenReqs, r.PostForm)
		f.mu.Unlock()
		switch r.PostForm.Get("grant_type") {
		case "authorization_code":
			if r.PostForm.Get("code") != "CODE1" || r.PostForm.Get("code_verifier") == "" || r.PostForm.Get("client_id") != "CID" {
				w.WriteHeader(400)
				io.WriteString(w, `{"error":"invalid_request"}`)
				return
			}
			io.WriteString(w, `{"access_token":"UAT1","refresh_token":"URT1","expires_in":7200,"token_type":"bearer"}`)
		case "refresh_token":
			f.mu.Lock()
			f.refreshN++
			n := f.refreshN
			f.mu.Unlock()
			fmt.Fprintf(w, `{"access_token":"UAT%d","refresh_token":"URT%d","expires_in":7200}`, n+1, n+1)
		}
	})
	mux.HandleFunc("/2/users/me", func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer UAT") {
			w.WriteHeader(401)
			return
		}
		io.WriteString(w, `{"data":{"id":"1001","name":"きうい","username":"kiwi_dori"}}`)
	})
	mux.HandleFunc("/2/activity/subscriptions", func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		if r.Method == "GET" {
			if r.Header.Get("Authorization") != "Bearer APPBEARER" {
				w.WriteHeader(401)
				return
			}
			b, _ := json.Marshal(map[string]any{"data": f.subs})
			w.Write(b)
			return
		}
		f.subAuth = append(f.subAuth, r.Header.Get("Authorization"))
		var in map[string]any
		json.NewDecoder(r.Body).Decode(&in)
		f.subs = append(f.subs, in)
		w.WriteHeader(201)
		io.WriteString(w, `{"data":{"subscription_id":"s1"}}`)
	})
	mux.HandleFunc("/2/activity/stream", func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		f.streams++
		st := f.streamStatus
		f.mu.Unlock()
		if r.Header.Get("Authorization") != "Bearer APPBEARER" {
			w.WriteHeader(401)
			io.WriteString(w, `{"title":"Unauthorized","detail":"Unauthorized"}`)
			return
		}
		if st != 200 {
			w.WriteHeader(st)
			io.WriteString(w, `{"title":"Too Many Requests"}`)
			return
		}
		fl := w.(http.Flusher)
		w.WriteHeader(200)
		fl.Flush()
		for {
			select {
			case <-r.Context().Done():
				return
			case line, ok := <-f.streamCh:
				if !ok || line == "CLOSE" {
					return
				}
				io.WriteString(w, line+"\r\n")
				fl.Flush()
			}
		}
	})
	return f, httptest.NewServer(mux)
}

func chatLine(msgID, text, authorID, name string, mod bool) string {
	b, _ := json.Marshal(map[string]any{"data": map[string]any{
		"event_uuid": "u-" + msgID, "created_at": "2026-12-08T14:00:00.000Z",
		"filter": map[string]string{"user_id": "1001"}, "event_type": "broadcast.chat", "tag": "kiwi_hub broadcast.chat",
		"payload": map[string]any{
			"broadcast_id": "1BRxx", "message_id": msgID, "message": text, "is_subscriber": false, "is_moderator": mod,
			"author": map[string]any{"data": map[string]any{"id": authorID, "username": "u" + authorID, "name": name,
				"profile_image_url": "https://pbs.twimg.com/profile_images/1/a_normal.jpg", "verified": false}},
		},
	}})
	return string(b)
}

func removeLine(msgID string) string {
	b, _ := json.Marshal(map[string]any{"data": map[string]any{
		"event_uuid": "r-" + msgID, "created_at": "2026-12-08T14:00:05.000Z", "filter": map[string]string{"user_id": "1001"},
		"event_type": "broadcast.chat.remove", "payload": map[string]any{"broadcast_id": "1BRxx", "message_id": msgID},
	}})
	return string(b)
}

func setupXApp(t *testing.T) (*App, http.Handler, *fakeX, *[]string, *bytes.Buffer) {
	f, srv := newFakeX(t)
	t.Cleanup(srv.Close)
	oldBase, oldAuth, oldIdle, oldMin := xAPIBase, xAuthorizeURL, xStreamIdle, xBackoffMin
	xAPIBase, xAuthorizeURL, xBackoffMin = srv.URL, srv.URL+"/i/oauth2/authorize", 50*time.Millisecond
	t.Cleanup(func() { xAPIBase, xAuthorizeURL, xStreamIdle, xBackoffMin = oldBase, oldAuth, oldIdle, oldMin })
	var opened []string
	openBrowserFn = func(u string) error { opened = append(opened, u); return nil }
	t.Cleanup(func() { openBrowserFn = openBrowser })
	logbuf := &bytes.Buffer{}
	log.SetOutput(logbuf)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	dir := t.TempDir()
	app := &App{dir: dir, cfgPath: filepath.Join(dir, "cfg.json"), hub: NewHub(), cfg: Config{Port: 18765}, xs: newXState(dir)}
	t.Cleanup(app.stopX) // 後片付け(グローバルを戻す前に受信を止める)
	return app, app.routes(), f, &opened, logbuf
}

func post(h http.Handler, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("POST", "http://127.0.0.1:18765"+path, strings.NewReader(body))
	req.Header.Set("X-Kiwi-Hub", "1")
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	for i := 0; i < 200; i++ {
		if cond() {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("timeout: %s", what)
}

func TestXFullFlow(t *testing.T) {
	app, h, f, opened, logbuf := setupXApp(t)
	ch, _ := app.hub.Subscribe()

	// 秘密情報の保存。返事にもステータスにも中身は出ない
	r := post(h, "/api/x/secrets", `{"bearer":"APPBEARER","client_id":"CID","client_secret":"CSECRET"}`)
	if r.Code != 200 || strings.Contains(r.Body.String(), "APPBEARER") || strings.Contains(r.Body.String(), "CSECRET") {
		t.Fatalf("secrets: %d %s", r.Code, r.Body.String())
	}
	st, _ := json.Marshal(app.statusPayload())
	if bytes.Contains(st, []byte("APPBEARER")) || bytes.Contains(st, []byte("CSECRET")) {
		t.Fatalf("status leaks secret: %s", st)
	}
	if fi, err := os.Stat(filepath.Join(app.dir, "kiwi_hub_secrets.json")); err != nil || (fi.Mode().Perm()&0o077 != 0 && os.PathSeparator == '/') {
		t.Fatalf("secrets file perm: %v %v", fi, err)
	}
	if b, _ := os.ReadFile(app.cfgPath); bytes.Contains(b, []byte("APPBEARER")) {
		t.Fatalf("secret in public config")
	}

	// ヘッダー無しは拒否
	req := httptest.NewRequest("POST", "http://127.0.0.1:18765/api/x/secrets", strings.NewReader(`{"bearer":"EVIL"}`))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 403 || app.xs.get().Bearer != "APPBEARER" {
		t.Fatalf("unguarded secrets: %d", rec.Code)
	}

	// 連携: ブラウザで認可ページを開く
	if r := post(h, "/api/x/login", `{}`); r.Code != 200 || len(*opened) != 1 {
		t.Fatalf("login: %d %v", r.Code, *opened)
	}
	au, _ := url.Parse((*opened)[0])
	q := au.Query()
	if q.Get("client_id") != "CID" || q.Get("code_challenge_method") != "S256" || q.Get("redirect_uri") != "http://127.0.0.1:18765/x/callback" ||
		!strings.Contains(q.Get("scope"), "broadcast.read") || !strings.Contains(q.Get("scope"), "offline.access") {
		t.Fatalf("authorize url: %s", (*opened)[0])
	}
	// 違うstateは拒否
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "http://127.0.0.1:18765/x/callback?state=bad&code=CODE1", nil))
	if rec.Code != 400 {
		t.Fatalf("bad state accepted: %d", rec.Code)
	}
	// LANのアドレスからは受け付けない
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "http://192.0.2.10:18765/x/callback?state="+q.Get("state")+"&code=CODE1", nil))
	if rec.Code != 403 {
		t.Fatalf("foreign host callback: %d", rec.Code)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "http://127.0.0.1:18765/x/callback?state="+q.Get("state")+"&code=CODE1", nil))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "連携しました") {
		t.Fatalf("callback: %d %s", rec.Code, rec.Body.String())
	}
	f.mu.Lock()
	tr := f.tokenReqs[0]
	f.mu.Unlock()
	if tr.Get("redirect_uri") != "http://127.0.0.1:18765/x/callback" || tr.Get("code_verifier") == "" {
		t.Fatalf("token req: %v", tr)
	}
	s := app.xs.get()
	if s.UserID != "1001" || s.Username != "kiwi_dori" || s.RefreshToken != "URT1" {
		t.Fatalf("linked state: %+v", s.Username)
	}
	// 同じstateは2回使えない
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "http://127.0.0.1:18765/x/callback?state="+q.Get("state")+"&code=CODE1", nil))
	if rec.Code != 400 {
		t.Fatalf("state reuse accepted")
	}

	// 購読: 2種類だけ、本人のトークンで、自分のuser_idで
	waitFor(t, "subscriptions", func() bool { f.mu.Lock(); defer f.mu.Unlock(); return len(f.subs) == 2 })
	f.mu.Lock()
	for i, sb := range f.subs {
		et := sb["event_type"].(string)
		if (et != "broadcast.chat" && et != "broadcast.chat.remove") || sb["filter"].(map[string]any)["user_id"] != "1001" || !strings.HasPrefix(f.subAuth[i], "Bearer UAT") {
			t.Fatalf("bad sub: %v %s", sb, f.subAuth[i])
		}
	}
	f.mu.Unlock()
	waitFor(t, "live", func() bool { app.mu.Lock(); defer app.mu.Unlock(); return app.xStatus.State == "live" })

	// コメント
	f.streamCh <- ""
	f.streamCh <- chatLine("m1", "こんばんは", "2002", "見る人", false)
	f.streamCh <- chatLine("m1", "こんばんは", "2002", "見る人", false) // 重複
	f.streamCh <- chatLine("m2", "配信者です", "1001", "きうい", true)
	f.streamCh <- `{"data":{"event_type":"broadcast.start","payload":{}}}` // 購読していない種類は無視
	f.streamCh <- "not json"
	got := readChats(t, ch, 2)
	if got[0]["src"] != "x" || got[0]["id"] != "m1" || got[0]["name"] != "見る人" || got[0]["photo"] != "https://pbs.twimg.com/profile_images/1/a_normal.jpg" {
		t.Fatalf("chat1: %v", got[0])
	}
	if parts := got[0]["parts"].([]any); parts[0].(map[string]any)["v"] != "こんばんは" {
		t.Fatalf("text: %v", parts)
	}
	if got[0]["ts"].(float64) != float64(time.Date(2026, 12, 8, 14, 0, 0, 0, time.UTC).UnixMilli()) {
		t.Fatalf("ts: %v", got[0]["ts"])
	}
	b2 := fmt.Sprint(got[1]["badges"])
	if got[1]["id"] != "m2" || !strings.Contains(b2, "owner") || !strings.Contains(b2, "moderator") {
		t.Fatalf("chat2: %v", got[1])
	}
	select {
	case extra := <-ch:
		if bytes.Contains(extra, []byte(`"m1"`)) {
			t.Fatalf("duplicate published")
		}
	case <-time.After(150 * time.Millisecond):
	}

	// 削除: 画面に消す指示、溜めた分からも消える、後で同じIDが来ても出ない
	f.streamCh <- removeLine("m1")
	rm := readType(t, ch, "remove")
	if rm["src"] != "x" || rm["id"] != "m1" {
		t.Fatalf("remove: %v", rm)
	}
	_, backlog := app.hub.Subscribe()
	for _, b := range backlog {
		if bytes.Contains(b, []byte(`"id":"m1"`)) {
			t.Fatalf("removed msg still in backlog")
		}
	}
	if len(backlog) != 1 {
		t.Fatalf("backlog should keep m2: %d", len(backlog))
	}

	// 切断 → 再接続(購読は作り直さない)
	f.streamCh <- "CLOSE"
	waitFor(t, "reconnect", func() bool { f.mu.Lock(); defer f.mu.Unlock(); return f.streams >= 2 })
	waitFor(t, "live again", func() bool { app.mu.Lock(); defer app.mu.Unlock(); return app.xStatus.State == "live" })
	f.mu.Lock()
	if len(f.subs) != 2 {
		t.Fatalf("resubscribed on reconnect: %d", len(f.subs))
	}
	f.mu.Unlock()
	f.streamCh <- chatLine("m3", "再接続後", "2003", "人3", false)
	if c := readChats(t, ch, 1); c[0]["id"] != "m3" {
		t.Fatalf("after reconnect: %v", c)
	}

	// ログに秘密が出ていない
	for _, sec := range []string{"APPBEARER", "CSECRET", "UAT1", "URT1", "CODE1"} {
		if strings.Contains(logbuf.String(), sec) {
			t.Fatalf("log leaks %s: %s", sec, logbuf.String())
		}
	}

	// 連携解除
	if r := post(h, "/api/x/secrets", `{"unlink":true}`); r.Code != 200 || app.xs.get().RefreshToken != "" {
		t.Fatalf("unlink failed")
	}
	waitFor(t, "off after unlink", func() bool { app.mu.Lock(); defer app.mu.Unlock(); return app.xStatus.State == "off" })
	app.stopX()
}

func readChats(t *testing.T, ch chan []byte, n int) []map[string]any {
	t.Helper()
	var out []map[string]any
	deadline := time.After(3 * time.Second)
	for len(out) < n {
		select {
		case b := <-ch:
			var m map[string]any
			json.Unmarshal(b, &m)
			if m["type"] == "chat" {
				out = append(out, m)
			}
		case <-deadline:
			t.Fatalf("got %d chats, want %d", len(out), n)
		}
	}
	return out
}

func readType(t *testing.T, ch chan []byte, typ string) map[string]any {
	t.Helper()
	deadline := time.After(3 * time.Second)
	for {
		select {
		case b := <-ch:
			var m map[string]any
			json.Unmarshal(b, &m)
			if m["type"] == typ {
				return m
			}
		case <-deadline:
			t.Fatalf("no %s", typ)
		}
	}
}

func TestXRefreshAndExpired(t *testing.T) {
	app, _, f, _, _ := setupXApp(t)
	app.xs.update(func(s *XSecrets) {
		s.Bearer, s.ClientID, s.UserID, s.Username = "APPBEARER", "CID", "1001", "kiwi_dori"
		s.AccessToken, s.RefreshToken, s.AccessExp = "OLD", "URT0", time.Now().Unix()-10 // 期限切れ
	})
	app.restartX()
	waitFor(t, "subs", func() bool { f.mu.Lock(); defer f.mu.Unlock(); return len(f.subs) == 2 })
	f.mu.Lock()
	if f.subAuth[0] != "Bearer UAT2" {
		t.Fatalf("should refresh before subscribe: %v", f.subAuth)
	}
	f.mu.Unlock()
	if s := app.xs.get(); s.RefreshToken != "URT2" {
		t.Fatalf("rotated refresh token not saved")
	}
	app.stopX()
}

func TestXAlreadySubscribedAndBadBearer(t *testing.T) {
	app, _, f, _, _ := setupXApp(t)
	f.subs = []map[string]any{
		{"event_type": "broadcast.chat", "filter": map[string]any{"user_id": "1001"}},
		{"event_type": "broadcast.chat.remove", "filter": map[string]any{"user_id": "1001"}},
	}
	app.xs.update(func(s *XSecrets) {
		s.Bearer, s.ClientID, s.UserID, s.Username = "APPBEARER", "CID", "1001", "kiwi_dori"
		s.AccessToken, s.RefreshToken, s.AccessExp = "UAT1", "URT1", time.Now().Unix()+3600
	})
	app.restartX()
	waitFor(t, "live", func() bool { app.mu.Lock(); defer app.mu.Unlock(); return app.xStatus.State == "live" })
	f.mu.Lock()
	if len(f.subs) != 2 {
		t.Fatalf("should not create duplicates: %d", len(f.subs))
	}
	f.mu.Unlock()
	app.stopX()

	// Bearer が違う → エラー表示して長めに待つ(何度も叩かない)
	app.xs.update(func(s *XSecrets) { s.Bearer = "WRONG" })
	f.mu.Lock()
	f.streams = 0
	f.mu.Unlock()
	app.restartX()
	waitFor(t, "error", func() bool {
		app.mu.Lock()
		defer app.mu.Unlock()
		return app.xStatus.State == "error" && strings.Contains(app.xStatus.Detail, "Bearer")
	})
	time.Sleep(300 * time.Millisecond)
	f.mu.Lock()
	if f.streams > 1 {
		t.Fatalf("hammering with bad bearer: %d", f.streams)
	}
	f.mu.Unlock()
	app.stopX()
}

func TestXNotConfiguredDoesNotTouchOthers(t *testing.T) {
	app, _, f, _, _ := setupXApp(t)
	app.restartX()
	waitFor(t, "off", func() bool { app.mu.Lock(); defer app.mu.Unlock(); return app.xStatus.State == "off" })
	f.mu.Lock()
	if f.streams != 0 {
		t.Fatalf("should not connect when unconfigured")
	}
	f.mu.Unlock()
	// YouTube・Twitchのコメントはそのまま流れる
	ch, _ := app.hub.Subscribe()
	app.hub.PublishChat(ChatMsg{Src: "yt", ID: "y1", Name: "a", Parts: []Part{{T: "text", V: "hi"}}})
	app.hub.PublishChat(ChatMsg{Src: "tw", ID: "t1", Name: "b", Parts: []Part{{T: "text", V: "yo"}}})
	if c := readChats(t, ch, 2); c[0]["src"] != "yt" || c[1]["src"] != "tw" {
		t.Fatalf("yt/tw broken: %v", c)
	}
}

func TestOverlayEventsPassRemove(t *testing.T) {
	app := &App{dir: t.TempDir(), hub: NewHub(), cfg: Config{Port: 18765, OverlayPort: 18766}}
	srv := httptest.NewServer(app.overlayHandler())
	defer srv.Close()
	res, err := http.Get(srv.URL + "/overlay/events")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	time.Sleep(100 * time.Millisecond)
	app.hub.PublishChat(ChatMsg{Src: "x", ID: "a1", Name: "n", Parts: []Part{{T: "text", V: "t"}}})
	app.hub.RemoveChat("x", "a1")
	app.broadcastStatus() // ステータスはコメント欄に流さない
	buf := make([]byte, 4096)
	var all []byte
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) && !bytes.Contains(all, []byte(`"type":"remove"`)) {
		n, _ := res.Body.Read(buf)
		all = append(all, buf[:n]...)
	}
	if !bytes.Contains(all, []byte(`"type":"chat"`)) || !bytes.Contains(all, []byte(`"type":"remove"`)) {
		t.Fatalf("overlay stream: %s", all)
	}
	if bytes.Contains(all, []byte(`"type":"status"`)) || bytes.Contains(all, []byte(`x_link`)) {
		t.Fatalf("status leaked to overlay: %s", all)
	}
}
