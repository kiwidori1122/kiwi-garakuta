package main

// Live Studio のチャット欄を読むChrome拡張(kiwi_x_chat)から、Xのコメントを受け取る口。
// X API を使わない方法。拡張は補助プログラムと同じPCのChromeで動き、127.0.0.1 にだけ送ってくる。

import (
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type xIngestMsg struct {
	ID     string   `json:"id"`     // 拡張が付けたID(Xのメッセージ ID があればそれ)
	Name   string   `json:"name"`   // 表示名
	User   string   `json:"user"`   // @ユーザー名(あれば)
	Photo  string   `json:"photo"`  // アイコンURL
	Text   string   `json:"text"`   // 本文
	TS     int64    `json:"ts"`     // ミリ秒(無ければ受け取った時刻)
	Badges []string `json:"badges"` // owner / moderator など
}

type xIngestBody struct {
	Messages  []xIngestMsg `json:"messages"`
	Removes   []string     `json:"removes"`
	Heartbeat bool         `json:"heartbeat"`
	Page      string       `json:"page"` // 読んでいるページの種類(表示用)
}

type xIngestState struct {
	mu   sync.Mutex
	at   time.Time
	page string
	n    int
}

var xIngest xIngestState

func (s *xIngestState) touch(page string, n int) {
	s.mu.Lock()
	s.at = time.Now()
	if page != "" {
		s.page = page
	}
	s.n += n
	s.mu.Unlock()
}

// 拡張から60秒以内に便りがあれば「受信中」
func (s *xIngestState) live() (bool, string, int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return !s.at.IsZero() && time.Since(s.at) < 60*time.Second, s.page, s.n
}

// 拡張(chrome-extension://)か、同じアドレスからだけ受け付ける。
// 普通のWebページからは X-Kiwi-Hub ヘッダー付きで送れない(事前確認に許可を返さない)ので届かない
func (a *App) ingestGuard(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		host := r.Host
		okHost := host == fmt.Sprintf("127.0.0.1:%d", a.cfg.Port) || host == fmt.Sprintf("localhost:%d", a.cfg.Port)
		origin := r.Header.Get("Origin")
		okOrigin := origin == "" || origin == "http://"+host || strings.HasPrefix(origin, "chrome-extension://")
		if !okHost || !okOrigin || r.Header.Get("X-Kiwi-Hub") != "1" || r.Method != http.MethodPost {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		h(w, r)
	}
}

func clip(s string, n int) string {
	s = strings.TrimSpace(s)
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	r := []rune(s)
	return string(r[:n])
}

func (a *App) handleXIngest(w http.ResponseWriter, r *http.Request) {
	var in xIngestBody
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in); err != nil {
		http.Error(w, "bad json", http.StatusBadRequest)
		return
	}
	if len(in.Messages) > 200 || len(in.Removes) > 200 {
		http.Error(w, "too many", http.StatusBadRequest)
		return
	}
	before, _, _ := xIngest.live()
	n := 0
	for _, m := range in.Messages {
		text := clip(m.Text, 500)
		name := clip(m.Name, 80)
		if text == "" || name == "" {
			continue
		}
		id := clip(m.ID, 120)
		if id == "" {
			sum := sha1.Sum([]byte(name + "\x00" + text + "\x00" + fmt.Sprint(m.TS)))
			id = "h" + hex.EncodeToString(sum[:8])
		}
		ts := m.TS
		if ts <= 0 {
			ts = time.Now().UnixMilli()
		}
		var badges []string
		for _, b := range m.Badges {
			switch b {
			case "owner", "moderator", "member", "verified":
				badges = append(badges, b)
			}
		}
		photo := ""
		if strings.HasPrefix(m.Photo, "https://pbs.twimg.com/") || strings.HasPrefix(m.Photo, "https://abs.twimg.com/") {
			photo = clip(m.Photo, 400)
		}
		a.hub.PublishChat(ChatMsg{Src: "x", ID: "e:" + id, Kind: "chat", Name: name, Photo: photo,
			Badges: badges, Parts: []Part{{T: "text", V: text}}, TS: ts})
		n++
	}
	for _, id := range in.Removes {
		if id = clip(id, 120); id != "" {
			a.hub.RemoveChat("x", "e:"+id)
		}
	}
	xIngest.touch(clip(in.Page, 40), n)
	if !before {
		a.broadcastStatus()
	}
	writeJSON(w, map[string]any{"ok": true, "accepted": n})
}

// X API の受信が未設定で、拡張から届いているときは、そちらの状態を見せる
func (a *App) xStatusForPanel(s SourceStatus) SourceStatus {
	if s.State == "live" || s.State == "connecting" {
		return s
	}
	if live, page, _ := xIngest.live(); live {
		d := "Live Studioから受信中(拡張)"
		if page != "" {
			d += " " + page
		}
		return SourceStatus{State: "live", Detail: d, Target: "拡張"}
	}
	return s
}
