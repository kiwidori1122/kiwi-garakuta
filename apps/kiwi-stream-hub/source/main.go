// kiwi_hub_helper: 配信まとめパネルの補助プログラム
//
//   - OBSのカスタムブラウザドック用のページ(panel.html)を http://127.0.0.1:18765/ で出す
//   - YouTubeのライブチャット(APIキー不要・クォータ消費なし)とTwitchのチャット(匿名)を読み、
//     1本にまとめて /events (Server-Sent Events) で流す
//   - Twitchのキー変更・開始/停止の指示を、同じフォルダのLuaスクリプトにファイルで渡す
//   - OBSが終了したら自分も終了する
package main

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

//go:embed panel.html
var panelHTML []byte

//go:embed overlay.html
var overlayHTML []byte

const defaultPort = 18765
const defaultOverlayPort = 18766

type Config struct {
	Port           int    `json:"port"`
	YouTubeHandle  string `json:"youtube_handle"`   // 例: @your_channel
	YouTubeVideoID string `json:"youtube_video_id"` // 空なら自動で探す
	TwitchChannel  string `json:"twitch_channel"`   // Twitchのログイン名(小文字)
	ExitWithOBS    bool   `json:"exit_with_obs"`    // OBSが終了したら終了する
	OverlayPort    int    `json:"overlay_port"`     // 配信画面用コメント欄のポート
	OverlayLAN     bool   `json:"overlay_lan"`      // 配信画面用コメント欄を同じLANの他のPC(2PC配信のゲーム用PCなど)からも見られるようにする
}

type Part struct {
	T   string `json:"t"`             // "text" | "img"
	V   string `json:"v"`             // 文字列 or 画像URL
	Alt string `json:"alt,omitempty"` // 画像の代替文字
}

type ChatMsg struct {
	Type   string   `json:"type"` // "chat"
	ID     string   `json:"id"`
	Src    string   `json:"src"`  // "yt" | "tw"
	Kind   string   `json:"kind"` // "chat" | "paid" | "member" | "system"
	Name   string   `json:"name"`
	Color  string   `json:"color,omitempty"`
	Photo  string   `json:"photo,omitempty"`
	Badges []string `json:"badges,omitempty"` // owner / moderator / member / verified / broadcaster / vip / sub
	Parts  []Part   `json:"parts"`
	Paid   string   `json:"paid,omitempty"`
	TS     int64    `json:"ts"` // ミリ秒
}

type SourceStatus struct {
	State  string `json:"state"`  // "off" | "searching" | "connecting" | "live" | "error"
	Detail string `json:"detail"` // 表示用の説明
	Target string `json:"target"` // 動画ID / チャンネル名
}

type App struct {
	dir      string
	cfgPath  string
	mu       sync.Mutex
	cfg      Config
	cancel   context.CancelFunc
	hub      *Hub
	ytStatus SourceStatus
	twStatus SourceStatus
	xStatus  SourceStatus
	xs       *xState
	xCancel  context.CancelFunc
	xDone    chan struct{}
}

func main() {
	// OBSから引き継いだハンドルを手放すため、最初に起動し直す(detach_windows.go)
	if detachIfNeeded() {
		return
	}
	exe, err := os.Executable()
	if err != nil {
		exe = os.Args[0]
	}
	dir := filepath.Dir(exe)
	if d := os.Getenv("KIWI_HUB_DIR"); d != "" {
		dir = d
	}
	logf, err := os.OpenFile(filepath.Join(dir, "kiwi_hub_helper.log"), os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err == nil {
		log.SetOutput(logf)
	}

	// テスト用(普段は使わない)
	if v := os.Getenv("KIWI_HUB_TEST_YT"); v != "" {
		youtubeBase = v
	}
	if v := os.Getenv("KIWI_HUB_TEST_TWITCH"); v != "" {
		twitchAddr, twitchUseTLS = v, false
	}

	if v := os.Getenv("KIWI_HUB_TEST_X"); v != "" {
		xAPIBase, xAuthorizeURL = v, v+"/i/oauth2/authorize"
	}

	app := &App{dir: dir, cfgPath: filepath.Join(dir, "kiwi_hub_config.json"), hub: NewHub(), xs: newXState(dir)}
	app.cfg = app.loadConfig()

	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", app.cfg.Port))
	if err != nil {
		// もう動いている(二重起動)ならそのまま終わる
		log.Printf("listen failed (already running?): %v", err)
		return
	}
	log.Printf("kiwi_hub_helper started on 127.0.0.1:%d dir=%s", app.cfg.Port, dir)

	// 前回の残り(キーを含むかもしれない指示)は消しておく
	_ = os.Remove(filepath.Join(dir, "twitch_cmd.json"))

	app.restartSources()
	app.restartX()
	if app.cfg.ExitWithOBS {
		go watchOBS(func() {
			log.Printf("OBS is not running; exit")
			os.Exit(0)
		})
	}
	go app.twitchStatusLoop()

	// 配信画面用のコメント欄(読むだけ)。2PC配信で別のPCのOBSからも見られるようにLANにも出す
	go app.serveOverlay()

	srv := &http.Server{Handler: app.routes(), ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(srv.Serve(ln))
}

func (a *App) loadConfig() Config {
	c := Config{Port: defaultPort, YouTubeHandle: "", ExitWithOBS: true,
		OverlayPort: defaultOverlayPort, OverlayLAN: true}
	b, err := os.ReadFile(a.cfgPath)
	if err == nil {
		_ = json.Unmarshal(b, &c)
	}
	if c.Port == 0 {
		c.Port = defaultPort
	}
	if c.OverlayPort == 0 {
		c.OverlayPort = defaultOverlayPort
	}
	// 新しい項目を書き足しておく
	a.saveConfig(c)
	return c
}

func (a *App) saveConfig(c Config) {
	b, _ := json.MarshalIndent(c, "", "  ")
	_ = os.WriteFile(a.cfgPath, b, 0o644)
}

func (a *App) restartSources() {
	a.mu.Lock()
	if a.cancel != nil {
		a.cancel()
	}
	ctx, cancel := context.WithCancel(context.Background())
	a.cancel = cancel
	cfg := a.cfg
	a.mu.Unlock()

	go runYouTube(ctx, cfg, a.hub, func(s SourceStatus) { a.setStatus("yt", s) })
	go runTwitch(ctx, cfg, a.hub, func(s SourceStatus) { a.setStatus("tw", s) })
}

// Xは YouTube・Twitch とは別に止めたり始めたりする(設定や連携が変わったとき)
func (a *App) restartX() {
	a.stopX()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	a.mu.Lock()
	a.xCancel, a.xDone = cancel, done
	a.mu.Unlock()
	go func() {
		defer close(done)
		runX(ctx, a.xs, a.hub, func(s SourceStatus) { a.setStatus("x", s) })
	}()
}

// 動いているXの受信を止めて、終わるまで待つ(最大5秒)
func (a *App) stopX() {
	a.mu.Lock()
	cancel, done := a.xCancel, a.xDone
	a.xCancel, a.xDone = nil, nil
	a.mu.Unlock()
	if cancel != nil {
		cancel()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
		}
	}
}

func (a *App) xRedirectURI() string {
	return fmt.Sprintf("http://127.0.0.1:%d/x/callback", a.cfg.Port)
}

func (a *App) setStatus(src string, s SourceStatus) {
	a.mu.Lock()
	switch src {
	case "yt":
		a.ytStatus = s
	case "x":
		a.xStatus = s
	default:
		a.twStatus = s
	}
	a.mu.Unlock()
	a.broadcastStatus()
}

func (a *App) statusPayload() map[string]any {
	a.mu.Lock()
	defer a.mu.Unlock()
	return map[string]any{
		"type":       "status",
		"yt":         a.ytStatus,
		"tw":         a.twStatus,
		"x":          a.xStatusForPanel(a.xStatus),
		"x_link":     a.xPublic(),
		"twitch_out": readTwitchOutStatus(a.dir),
	}
}

func (a *App) broadcastStatus() {
	b, _ := json.Marshal(a.statusPayload())
	a.hub.PublishRaw(b, false)
}

// Luaスクリプトが書く Twitch送信の状態ファイルを読む
func readTwitchOutStatus(dir string) map[string]any {
	b, err := os.ReadFile(filepath.Join(dir, "twitch_status.json"))
	if err != nil {
		return map[string]any{"script": false}
	}
	m := map[string]any{}
	if json.Unmarshal(b, &m) != nil {
		return map[string]any{"script": false}
	}
	// 10秒以上更新が無ければ、スクリプトが止まっている
	st, err := os.Stat(filepath.Join(dir, "twitch_status.json"))
	m["script"] = err == nil && time.Since(st.ModTime()) < 10*time.Second
	return m
}

func (a *App) twitchStatusLoop() {
	var last string
	lastIngest := false
	for {
		time.Sleep(1 * time.Second)
		// 拡張からの便りが途絶えたら、パネルの表示を戻す
		if live, _, _ := xIngest.live(); live != lastIngest {
			lastIngest = live
			a.broadcastStatus()
		}
		st := readTwitchOutStatus(a.dir)
		if f, ok := st["last_cmd_id"].(float64); ok {
			pruneTwitchCommands(a.dir, int64(f))
		}
		delete(st, "last_cmd_id")
		b, _ := json.Marshal(st)
		// 更新日時以外が変わったときだけ流す
		s := string(b)
		if s != last {
			last = s
			a.broadcastStatus()
		}
	}
}

// ---- HTTP ----

func (a *App) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" && r.URL.Path != "/panel.html" {
			http.NotFound(w, r)
			return
		}
		// 開発用: 同じフォルダに panel.html があればそちらを優先する
		if b, err := os.ReadFile(filepath.Join(a.dir, "panel.html")); err == nil {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(b)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(panelHTML)
	})
	mux.HandleFunc("/events", func(w http.ResponseWriter, r *http.Request) { a.handleEvents(w, r, false) })
	a.overlayRoutes(mux)
	mux.HandleFunc("/api/config", a.guard(a.handleConfig))
	mux.HandleFunc("/api/twitch", a.guard(a.handleTwitch))
	mux.HandleFunc("/api/open", a.guard(a.handleOpen))
	mux.HandleFunc("/api/x/secrets", a.guard(a.handleXSecrets))
	mux.HandleFunc("/api/x/login", a.guard(a.handleXLogin))
	mux.HandleFunc("/x/callback", a.handleXCallback)
	mux.HandleFunc("/api/x/ingest", a.ingestGuard(a.handleXIngest))
	mux.HandleFunc("/api/status", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, a.statusPayload())
	})
	return mux
}

// 他のWebページから勝手に操作されないようにする
func (a *App) guard(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		host := r.Host
		okHost := host == fmt.Sprintf("127.0.0.1:%d", a.cfg.Port) || host == fmt.Sprintf("localhost:%d", a.cfg.Port)
		origin := r.Header.Get("Origin")
		okOrigin := origin == "" || origin == "http://"+host
		if !okHost || !okOrigin || r.Header.Get("X-Kiwi-Hub") != "1" {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		h(w, r)
	}
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(v)
}

func (a *App) handleConfig(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		a.mu.Lock()
		c := a.cfg
		a.mu.Unlock()
		writeJSON(w, c)
	case http.MethodPost:
		var in Config
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&in); err != nil {
			http.Error(w, "bad json", http.StatusBadRequest)
			return
		}
		a.mu.Lock()
		c := a.cfg
		c.YouTubeHandle = normalizeHandle(in.YouTubeHandle)
		c.YouTubeVideoID = extractVideoID(in.YouTubeVideoID)
		c.TwitchChannel = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(in.TwitchChannel), "#"))
		a.cfg = c
		a.mu.Unlock()
		a.saveConfig(c)
		a.restartSources()
		writeJSON(w, c)
	default:
		http.Error(w, "method", http.StatusMethodNotAllowed)
	}
}

func (a *App) handleTwitch(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", http.StatusMethodNotAllowed)
		return
	}
	var in struct {
		Action string `json:"action"` // setKey | start | stop | xSetKey | xSetServer | xStart | xStop
		Key    string `json:"key"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<14)).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	switch in.Action {
	case "setKey", "xSetKey":
		in.Key = strings.TrimSpace(in.Key)
		if in.Key == "" {
			http.Error(w, "empty key", http.StatusBadRequest)
			return
		}
	case "xSetServer":
		// Xのサーバー URL(Live Studio の RTMPS / RTMP URL)
		in.Key = strings.TrimSpace(in.Key)
		low := strings.ToLower(in.Key)
		if !(strings.HasPrefix(low, "rtmps://") || strings.HasPrefix(low, "rtmp://")) || strings.ContainsAny(in.Key, " \t\r\n") {
			http.Error(w, "URLは rtmps:// か rtmp:// で始めてください", http.StatusBadRequest)
			return
		}
	case "start", "stop", "xStart", "xStop":
	default:
		http.Error(w, "bad action", http.StatusBadRequest)
		return
	}
	if err := writeTwitchCommand(a.dir, in.Action, in.Key); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

// 決まったページだけを既定のブラウザで開く(OBSのドックの中では新しいウィンドウが開けないため)
// テストで差し替えられるように変数にしておく
var openBrowserFn = openBrowser

var openTargets = map[string]string{
	"xLiveStudio": "https://studio.x.com/live",
}

func (a *App) handleOpen(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", http.StatusMethodNotAllowed)
		return
	}
	var in struct {
		Target string `json:"target"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	u, ok := openTargets[in.Target]
	if !ok {
		http.Error(w, "bad target", http.StatusBadRequest)
		return
	}
	if err := openBrowserFn(u); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

// Luaスクリプトへの指示。1秒ごとに読まれ、処理済みのID(last_cmd_id)が状態ファイルに書かれる。
// 処理済みになった指示(キーを含む)はファイルから消す。
type twitchCmdEntry struct {
	ID     int64  `json:"id"`
	Action string `json:"action"`
	Key    string `json:"key"`
}

var (
	cmdMu     sync.Mutex
	cmdQueue  []twitchCmdEntry
	cmdLastID int64
)

func writeCmdFile(dir string) error {
	cmdPath := filepath.Join(dir, "twitch_cmd.json")
	if len(cmdQueue) == 0 {
		if err := os.Remove(cmdPath); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}
	b, _ := json.Marshal(map[string]any{"cmds": cmdQueue})
	tmp := cmdPath + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, cmdPath)
}

func writeTwitchCommand(dir, action, key string) error {
	cmdMu.Lock()
	defer cmdMu.Unlock()
	id := time.Now().UnixMilli()
	if id <= cmdLastID {
		id = cmdLastID + 1
	}
	cmdLastID = id
	cmdQueue = append(cmdQueue, twitchCmdEntry{ID: id, Action: action, Key: key})
	if len(cmdQueue) > 20 {
		cmdQueue = cmdQueue[len(cmdQueue)-20:]
	}
	return writeCmdFile(dir)
}

// スクリプトが処理した指示をキューから消す。2分以上残ったもの(スクリプトが動いていない)も消す
func pruneTwitchCommands(dir string, done int64) {
	cmdMu.Lock()
	defer cmdMu.Unlock()
	if len(cmdQueue) == 0 {
		return
	}
	cut := time.Now().Add(-2 * time.Minute).UnixMilli()
	kept := cmdQueue[:0]
	for _, c := range cmdQueue {
		if c.ID > done && c.ID > cut {
			kept = append(kept, c)
		}
	}
	if len(kept) != len(cmdQueue) {
		cmdQueue = kept
		_ = writeCmdFile(dir)
	}
}

// 配信画面用コメント欄: コメントを読むだけの機能しか置かない(操作やキーには触れられない)
func (a *App) overlayRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/overlay", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		if b, err := os.ReadFile(filepath.Join(a.dir, "overlay.html")); err == nil {
			w.Write(b) // 同じフォルダに置けば見た目を差し替えられる
			return
		}
		w.Write(overlayHTML)
	})
	mux.HandleFunc("/overlay/events", func(w http.ResponseWriter, r *http.Request) { a.handleEvents(w, r, true) })
}

func (a *App) overlayHandler() http.Handler {
	mux := http.NewServeMux()
	a.overlayRoutes(mux)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" {
			http.Redirect(w, r, "/overlay", http.StatusFound)
			return
		}
		http.NotFound(w, r)
	})
	return mux
}

func (a *App) serveOverlay() {
	host := "127.0.0.1"
	if a.cfg.OverlayLAN {
		host = "0.0.0.0"
	}
	addr := fmt.Sprintf("%s:%d", host, a.cfg.OverlayPort)
	srv := &http.Server{Addr: addr, Handler: a.overlayHandler(), ReadHeaderTimeout: 10 * time.Second}
	log.Printf("overlay on %s", addr)
	if err := srv.ListenAndServe(); err != nil {
		log.Printf("overlay listen failed: %v", err)
	}
}

func (a *App) handleEvents(w http.ResponseWriter, r *http.Request, chatOnly bool) {
	fl, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "no flush", 500)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Connection", "keep-alive")

	ch, backlog := a.hub.Subscribe()
	defer a.hub.Unsubscribe(ch)

	if !chatOnly {
		st, _ := json.Marshal(a.statusPayload())
		fmt.Fprintf(w, "data: %s\n\n", st)
	} else if len(backlog) > 30 {
		backlog = backlog[len(backlog)-30:]
	}
	for _, b := range backlog {
		fmt.Fprintf(w, "data: %s\n\n", b)
	}
	fl.Flush()

	ping := time.NewTicker(15 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case b, ok := <-ch:
			if !ok {
				return
			}
			if chatOnly && !bytes.HasPrefix(b, []byte(`{"type":"chat"`)) && !bytes.HasPrefix(b, []byte(`{"type":"remove"`)) {
				continue
			}
			fmt.Fprintf(w, "data: %s\n\n", b)
			fl.Flush()
		case <-ping.C:
			fmt.Fprint(w, ": ping\n\n")
			fl.Flush()
		}
	}
}

// ---- Hub: 接続中のパネルへ配る ----

type Hub struct {
	mu      sync.Mutex
	subs    map[chan []byte]struct{}
	backlog [][]byte
	keys    []string // backlog と同じ並び。コメントなら "src:id"
	seen    map[string]time.Time
}

func NewHub() *Hub {
	return &Hub{subs: map[chan []byte]struct{}{}, seen: map[string]time.Time{}}
}

func (h *Hub) Subscribe() (chan []byte, [][]byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	ch := make(chan []byte, 256)
	h.subs[ch] = struct{}{}
	bl := make([][]byte, len(h.backlog))
	copy(bl, h.backlog)
	return ch, bl
}

func (h *Hub) Unsubscribe(ch chan []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.subs, ch)
}

// 同じコメントを2回流さない(再接続時など)
func (h *Hub) PublishChat(m ChatMsg) {
	h.mu.Lock()
	key := m.Src + ":" + m.ID
	if m.ID != "" {
		if _, dup := h.seen[key]; dup {
			h.mu.Unlock()
			return
		}
		h.seen[key] = time.Now()
		if len(h.seen) > 5000 {
			cut := time.Now().Add(-2 * time.Hour)
			for k, t := range h.seen {
				if t.Before(cut) {
					delete(h.seen, k)
				}
			}
		}
	}
	h.mu.Unlock()
	m.Type = "chat"
	b, _ := json.Marshal(m)
	h.publish(b, true, key)
}

// 配信元で消されたコメントを、溜めてある分から外して、表示中の画面にも消すよう伝える
func (h *Hub) RemoveChat(src, id string) {
	key := src + ":" + id
	h.mu.Lock()
	kb, kk := h.backlog[:0], h.keys[:0]
	for i, b := range h.backlog {
		if h.keys[i] != key {
			kb = append(kb, b)
			kk = append(kk, h.keys[i])
		}
	}
	h.backlog, h.keys = kb, kk
	h.seen[key] = time.Now() // 後から同じIDが届いても出さない
	h.mu.Unlock()
	// コメント欄側は先頭の "type" で振り分けるので、順番が決まる構造体で書く
	b, _ := json.Marshal(struct {
		Type string `json:"type"`
		Src  string `json:"src"`
		ID   string `json:"id"`
	}{"remove", src, id})
	h.publish(b, false, "")
}

func (h *Hub) PublishRaw(b []byte, keep bool) { h.publish(b, keep, "") }

func (h *Hub) publish(b []byte, keep bool, key string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if keep {
		h.backlog = append(h.backlog, b)
		h.keys = append(h.keys, key)
		if len(h.backlog) > 200 {
			h.backlog = h.backlog[len(h.backlog)-200:]
			h.keys = h.keys[len(h.keys)-200:]
		}
	}
	for ch := range h.subs {
		select {
		case ch <- b:
		default: // 遅いパネルは飛ばす
		}
	}
}

// ---- 小物 ----

func normalizeHandle(s string) string {
	s = strings.TrimSpace(s)
	s = strings.TrimPrefix(s, "https://")
	s = strings.TrimPrefix(s, "www.")
	s = strings.TrimPrefix(s, "youtube.com/")
	s = strings.TrimSuffix(s, "/")
	if s == "" {
		return ""
	}
	if strings.HasPrefix(s, "channel/") || strings.HasPrefix(s, "@") {
		return s
	}
	return "@" + s
}

func extractVideoID(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	for _, sep := range []string{"v=", "/live/", "youtu.be/", "/shorts/"} {
		if i := strings.Index(s, sep); i >= 0 {
			s = s[i+len(sep):]
			break
		}
	}
	if i := strings.IndexAny(s, "&?/#"); i >= 0 {
		s = s[:i]
	}
	if len(s) > 20 {
		s = s[:20]
	}
	return s
}

func sleepCtx(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return true
	}
}

// ---- X の連携設定 ----

func (a *App) xPublic() map[string]any {
	if a.xs == nil {
		return map[string]any{}
	}
	p := a.xs.public()
	p["redirect_uri"] = a.xRedirectURI()
	return p
}

// 秘密情報は受け取って保存するだけ。返すのは「設定済みかどうか」だけ
func (a *App) handleXSecrets(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", http.StatusMethodNotAllowed)
		return
	}
	var in struct {
		Bearer       string `json:"bearer"`
		ClientID     string `json:"client_id"`
		ClientSecret string `json:"client_secret"`
		ClearSecret  bool   `json:"clear_secret"`
		Unlink       bool   `json:"unlink"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<14)).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	for _, v := range []string{in.Bearer, in.ClientID, in.ClientSecret} {
		if strings.ContainsAny(v, " \t\r\n") {
			http.Error(w, "空白や改行が入っています", http.StatusBadRequest)
			return
		}
	}
	err := a.xs.update(func(s *XSecrets) {
		if in.Bearer != "" {
			s.Bearer = in.Bearer
		}
		if in.ClientID != "" && in.ClientID != s.ClientID {
			s.ClientID = in.ClientID
			// 別のアプリになったら連携もやり直し
			s.AccessToken, s.RefreshToken, s.AccessExp = "", "", 0
		}
		if in.ClientSecret != "" {
			s.ClientSecret = in.ClientSecret
		}
		if in.ClearSecret {
			s.ClientSecret = ""
		}
		if in.Unlink {
			s.AccessToken, s.RefreshToken, s.AccessExp, s.UserID, s.Username = "", "", 0, "", ""
		}
	})
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	a.restartX()
	a.broadcastStatus()
	writeJSON(w, a.xPublic())
}

func (a *App) handleXLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", http.StatusMethodNotAllowed)
		return
	}
	u, err := a.xs.beginLogin(a.xRedirectURI())
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err := openBrowserFn(u); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

// Xのログイン後にブラウザが戻ってくる先。stateが一致したときだけ受け付ける
func (a *App) handleXCallback(w http.ResponseWriter, r *http.Request) {
	page := func(code int, msg string) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.WriteHeader(code)
		fmt.Fprintf(w, `<!DOCTYPE html><meta charset="utf-8"><title>Xと連携</title><body style="font-family:sans-serif;padding:2em"><p>%s</p></body>`, htmlEscape(msg))
	}
	if r.Host != fmt.Sprintf("127.0.0.1:%d", a.cfg.Port) {
		page(http.StatusForbidden, "このアドレスでは受け付けません")
		return
	}
	q := r.URL.Query()
	if e := q.Get("error"); e != "" {
		page(http.StatusBadRequest, "連携できませんでした: "+e)
		return
	}
	if err := a.xs.finishLogin(r.Context(), q.Get("state"), q.Get("code"), a.xRedirectURI()); err != nil {
		log.Printf("x: login failed: %v", err)
		page(http.StatusBadRequest, "連携できませんでした: "+err.Error())
		return
	}
	log.Printf("x: linked")
	a.restartX()
	a.broadcastStatus()
	page(http.StatusOK, "Xと連携しました。このタブは閉じてかまいません。")
}

func htmlEscape(s string) string {
	r := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;", "'", "&#39;")
	return r.Replace(s)
}
