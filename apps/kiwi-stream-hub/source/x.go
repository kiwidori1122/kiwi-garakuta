package main

// X(Twitter)ライブのコメントを X Activity API で受け取る。
//
//   - 受信: GET /2/activity/stream(持続HTTPストリーム。公開Webhookは不要)。アプリのBearerトークンで接続
//   - 購読: broadcast.chat(コメント)と broadcast.chat.remove(削除)だけ。どちらも非公開イベントなので、
//     配信者本人の OAuth 2.0(PKCE、broadcast.read)のトークンで作る。料金表ではどちらも課金対象外
//   - 秘密情報(Bearer・Client Secret・トークン)は kiwi_hub_secrets.json に分けて保存し、
//     パネルにもコメント欄(LAN)にも出さない。ログにも書かない
//   - Xがつながらなくても、YouTube・Twitchの取得とは別に動くので影響しない

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// テストで差し替える
var (
	xAPIBase       = "https://api.x.com"
	xAuthorizeURL  = "https://x.com/i/oauth2/authorize"
	xStreamIdle    = 5 * time.Minute // この間なにも届かなければ切って再接続(キープアライブも含む)
	xHTTPClient    = &http.Client{Timeout: 30 * time.Second}
	xStreamClient  = &http.Client{} // ストリームはタイムアウトなし(無通信は xStreamIdle で見る)
	xBackoffMin    = 5 * time.Second
	xBackoffMax    = 5 * time.Minute
	xRateLimitWait = 60 * time.Second
)

const xScopes = "broadcast.read users.read tweet.read offline.access"

var xEventTypes = []string{"broadcast.chat", "broadcast.chat.remove"}

type XSecrets struct {
	Bearer       string `json:"x_bearer"`
	ClientID     string `json:"x_client_id"`
	ClientSecret string `json:"x_client_secret,omitempty"`
	AccessToken  string `json:"x_access_token,omitempty"`
	RefreshToken string `json:"x_refresh_token,omitempty"`
	AccessExp    int64  `json:"x_access_exp,omitempty"` // unix秒
	UserID       string `json:"x_user_id,omitempty"`
	Username     string `json:"x_username,omitempty"`
}

type xState struct {
	mu       sync.Mutex
	path     string
	sec      XSecrets
	pending  map[string]string // state -> code_verifier
	pendTime map[string]time.Time
}

func newXState(dir string) *xState {
	x := &xState{path: filepath.Join(dir, "kiwi_hub_secrets.json"), pending: map[string]string{}, pendTime: map[string]time.Time{}}
	if b, err := os.ReadFile(x.path); err == nil {
		_ = json.Unmarshal(b, &x.sec)
	}
	return x
}

func (x *xState) get() XSecrets {
	x.mu.Lock()
	defer x.mu.Unlock()
	return x.sec
}

func (x *xState) update(f func(s *XSecrets)) error {
	x.mu.Lock()
	defer x.mu.Unlock()
	f(&x.sec)
	b, _ := json.MarshalIndent(x.sec, "", "  ")
	tmp := x.path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, x.path)
}

// パネルに返してよい情報だけ
func (x *xState) public() map[string]any {
	s := x.get()
	return map[string]any{
		"has_bearer":    s.Bearer != "",
		"has_client_id": s.ClientID != "",
		"has_secret":    s.ClientSecret != "",
		"linked":        s.RefreshToken != "" && s.UserID != "",
		"username":      s.Username,
		"redirect_uri":  "", // routes 側で入れる
	}
}

// ---- OAuth 2.0 (PKCE) ----

func randURLSafe(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func (x *xState) beginLogin(redirectURI string) (string, error) {
	s := x.get()
	if s.ClientID == "" {
		return "", errors.New("Client ID が未設定です")
	}
	state := randURLSafe(24)
	verifier := randURLSafe(48)
	sum := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(sum[:])
	x.mu.Lock()
	// 古い(10分以上前の)ログイン待ちは捨てる
	for k, t := range x.pendTime {
		if time.Since(t) > 10*time.Minute {
			delete(x.pending, k)
			delete(x.pendTime, k)
		}
	}
	x.pending[state] = verifier
	x.pendTime[state] = time.Now()
	x.mu.Unlock()
	q := url.Values{
		"response_type":         {"code"},
		"client_id":             {s.ClientID},
		"redirect_uri":          {redirectURI},
		"scope":                 {xScopes},
		"state":                 {state},
		"code_challenge":        {challenge},
		"code_challenge_method": {"S256"},
	}
	return xAuthorizeURL + "?" + q.Encode(), nil
}

type xTokenResp struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresIn    int64  `json:"expires_in"`
	Error        string `json:"error"`
	ErrorDesc    string `json:"error_description"`
}

func (x *xState) tokenRequest(ctx context.Context, form url.Values) (*xTokenResp, error) {
	s := x.get()
	form.Set("client_id", s.ClientID)
	req, _ := http.NewRequestWithContext(ctx, "POST", xAPIBase+"/2/oauth2/token", strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	if s.ClientSecret != "" { // 機密クライアント(Web App)の場合
		req.SetBasicAuth(s.ClientID, s.ClientSecret)
	}
	res, err := xHTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	var t xTokenResp
	b, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	_ = json.Unmarshal(b, &t)
	if res.StatusCode != 200 || t.AccessToken == "" {
		msg := t.ErrorDesc
		if msg == "" {
			msg = t.Error
		}
		if msg == "" {
			msg = res.Status
		}
		return nil, fmt.Errorf("トークン取得に失敗: %s", msg)
	}
	return &t, nil
}

func (x *xState) saveToken(t *xTokenResp) error {
	return x.update(func(s *XSecrets) {
		s.AccessToken = t.AccessToken
		if t.RefreshToken != "" { // リフレッシュトークンは使うたびに新しくなる
			s.RefreshToken = t.RefreshToken
		}
		if t.ExpiresIn > 0 {
			s.AccessExp = time.Now().Unix() + t.ExpiresIn - 60
		} else {
			s.AccessExp = time.Now().Unix() + 3600
		}
	})
}

func (x *xState) finishLogin(ctx context.Context, state, code, redirectURI string) error {
	x.mu.Lock()
	verifier, ok := x.pending[state]
	delete(x.pending, state)
	delete(x.pendTime, state)
	x.mu.Unlock()
	if !ok || state == "" {
		return errors.New("ログインの確認に失敗しました(もう一度「Xと連携」から)")
	}
	t, err := x.tokenRequest(ctx, url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"redirect_uri":  {redirectURI},
		"code_verifier": {verifier},
	})
	if err != nil {
		return err
	}
	if err := x.saveToken(t); err != nil {
		return err
	}
	// 自分のユーザーIDを調べる(購読のフィルタに使う)
	var me struct {
		Data struct {
			ID       string `json:"id"`
			Username string `json:"username"`
		} `json:"data"`
	}
	if err := xGetJSON(ctx, "/2/users/me", t.AccessToken, &me); err != nil {
		return fmt.Errorf("ユーザー情報を取得できません: %w", err)
	}
	if me.Data.ID == "" {
		return errors.New("ユーザー情報を取得できません")
	}
	return x.update(func(s *XSecrets) { s.UserID = me.Data.ID; s.Username = me.Data.Username })
}

// 期限が切れていればリフレッシュしてから返す
func (x *xState) userToken(ctx context.Context) (string, error) {
	s := x.get()
	if s.RefreshToken == "" {
		return "", errXNotLinked
	}
	if s.AccessToken != "" && time.Now().Unix() < s.AccessExp {
		return s.AccessToken, nil
	}
	t, err := x.tokenRequest(ctx, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {s.RefreshToken}})
	if err != nil {
		return "", fmt.Errorf("%w: %v", errXAuthExpired, err)
	}
	if err := x.saveToken(t); err != nil {
		return "", err
	}
	return t.AccessToken, nil
}

var (
	errXNotLinked   = errors.New("Xと連携していません")
	errXAuthExpired = errors.New("Xの連携が切れました(もう一度「Xと連携」を押してください)")
)

// ---- API ----

type xAPIError struct {
	Status int
	Msg    string
}

func (e *xAPIError) Error() string { return fmt.Sprintf("HTTP %d %s", e.Status, e.Msg) }

func xDo(ctx context.Context, method, path, token string, body any, out any) error {
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, _ := http.NewRequestWithContext(ctx, method, xAPIBase+path, rd)
	req.Header.Set("Authorization", "Bearer "+token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := xHTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode/100 != 2 {
		return &xAPIError{Status: res.StatusCode, Msg: xErrText(b)}
	}
	if out != nil {
		return json.Unmarshal(b, out)
	}
	return nil
}

func xGetJSON(ctx context.Context, path, token string, out any) error {
	return xDo(ctx, "GET", path, token, nil, out)
}

// エラー本文から短い説明だけ取り出す(トークンは含まれない)
func xErrText(b []byte) string {
	var e struct {
		Title  string `json:"title"`
		Detail string `json:"detail"`
		Errors []struct {
			Message string `json:"message"`
		} `json:"errors"`
	}
	if json.Unmarshal(b, &e) == nil {
		if e.Detail != "" {
			return e.Detail
		}
		if len(e.Errors) > 0 {
			return e.Errors[0].Message
		}
		if e.Title != "" {
			return e.Title
		}
	}
	s := strings.TrimSpace(string(b))
	if len(s) > 120 {
		s = s[:120]
	}
	return s
}

// broadcast.chat / broadcast.chat.remove の購読が無ければ作る
func (x *xState) ensureSubscriptions(ctx context.Context) error {
	s := x.get()
	have := map[string]bool{}
	var list struct {
		Data []struct {
			EventType string `json:"event_type"`
			Filter    struct {
				UserID string `json:"user_id"`
			} `json:"filter"`
		} `json:"data"`
	}
	// 一覧はアプリのBearerで見られる。見られなくても作成に進む(重複はエラーを無視)
	if err := xGetJSON(ctx, "/2/activity/subscriptions", s.Bearer, &list); err == nil {
		for _, d := range list.Data {
			if d.Filter.UserID == s.UserID {
				have[d.EventType] = true
			}
		}
	}
	for _, et := range xEventTypes {
		if have[et] {
			continue
		}
		tok, err := x.userToken(ctx)
		if err != nil {
			return err
		}
		body := map[string]any{"event_type": et, "filter": map[string]string{"user_id": s.UserID}, "tag": "kiwi_hub " + et}
		err = xDo(ctx, "POST", "/2/activity/subscriptions", tok, body, nil)
		var ae *xAPIError
		if errors.As(err, &ae) && (ae.Status == 409 || strings.Contains(strings.ToLower(ae.Msg), "duplicate") || strings.Contains(strings.ToLower(ae.Msg), "already")) {
			err = nil
		}
		if err != nil {
			if errors.As(err, &ae) && ae.Status == 401 {
				_ = x.update(func(s *XSecrets) { s.AccessExp = 0 }) // 次はリフレッシュから
				return fmt.Errorf("%w: %v", errXAuthExpired, err)
			}
			return fmt.Errorf("購読(%s)を作れません: %v", et, err)
		}
		log.Printf("x: subscribed %s", et)
	}
	return nil
}

// ---- 受信ループ ----

func runX(ctx context.Context, xs *xState, hub *Hub, status func(SourceStatus)) {
	backoff := xBackoffMin
	subscribed := false
	for ctx.Err() == nil {
		s := xs.get()
		switch {
		case s.Bearer == "" || s.ClientID == "":
			status(SourceStatus{State: "off", Detail: "未設定"})
			return
		case s.RefreshToken == "" || s.UserID == "":
			status(SourceStatus{State: "off", Detail: "Xと連携していません"})
			return
		}
		target := "@" + s.Username
		if !subscribed {
			status(SourceStatus{State: "connecting", Detail: "購読を確認中", Target: target})
			if err := xs.ensureSubscriptions(ctx); err != nil {
				if ctx.Err() != nil {
					return
				}
				log.Printf("x: %v", err)
				if errors.Is(err, errXAuthExpired) || errors.Is(err, errXNotLinked) {
					status(SourceStatus{State: "error", Detail: err.Error(), Target: target})
					return // 本人がもう一度連携するまで待つ
				}
				status(SourceStatus{State: "error", Detail: "再試行中: " + err.Error(), Target: target})
				if !sleepCtx(ctx, backoff) {
					return
				}
				backoff = minDur(backoff*2, xBackoffMax)
				continue
			}
			subscribed = true
		}
		status(SourceStatus{State: "connecting", Detail: "接続中", Target: target})
		err := xStreamSession(ctx, s, hub, func() {
			backoff = xBackoffMin
			status(SourceStatus{State: "live", Detail: "受信中", Target: target})
		}, func(ev string) {
			if ev == "revoked" {
				_ = xs.update(func(s *XSecrets) { s.AccessToken = ""; s.RefreshToken = "" })
			}
		})
		if ctx.Err() != nil {
			return
		}
		if errors.Is(err, errXRevoked) {
			status(SourceStatus{State: "error", Detail: err.Error(), Target: target})
			return
		}
		wait := backoff
		var ae *xAPIError
		if errors.As(err, &ae) {
			switch ae.Status {
			case 401, 403:
				status(SourceStatus{State: "error", Detail: "Bearerトークンを確認してください: " + ae.Error(), Target: target})
				wait = xBackoffMax
			case 429:
				wait = maxDur(xRateLimitWait, backoff)
			}
		}
		log.Printf("x: stream: %v", err)
		if !(ae != nil && (ae.Status == 401 || ae.Status == 403)) {
			status(SourceStatus{State: "error", Detail: "再接続中: " + err.Error(), Target: target})
		}
		if !sleepCtx(ctx, wait) {
			return
		}
		backoff = minDur(backoff*2, xBackoffMax)
	}
}

var errXRevoked = errors.New("Xの連携が解除されました(もう一度「Xと連携」を押してください)")

func minDur(a, b time.Duration) time.Duration {
	if a < b {
		return a
	}
	return b
}
func maxDur(a, b time.Duration) time.Duration {
	if a > b {
		return a
	}
	return b
}

type xEnvelope struct {
	Data *struct {
		EventUUID string          `json:"event_uuid"`
		CreatedAt string          `json:"created_at"`
		EventType string          `json:"event_type"`
		Filter    json.RawMessage `json:"filter"`
		Payload   json.RawMessage `json:"payload"`
	} `json:"data"`
	Errors []struct {
		Title   string `json:"title"`
		Detail  string `json:"detail"`
		Message string `json:"message"`
	} `json:"errors"`
}

type xChatPayload struct {
	BroadcastID string `json:"broadcast_id"`
	MessageID   string `json:"message_id"`
	Message     string `json:"message"`
	IsSub       bool   `json:"is_subscriber"`
	IsMod       bool   `json:"is_moderator"`
	Author      struct {
		Data struct {
			ID              string `json:"id"`
			Username        string `json:"username"`
			Name            string `json:"name"`
			ProfileImageURL string `json:"profile_image_url"`
			Verified        bool   `json:"verified"`
		} `json:"data"`
	} `json:"author"`
}

func xStreamSession(ctx context.Context, s XSecrets, hub *Hub, onConnected func(), onEvent func(string)) error {
	sctx, cancel := context.WithCancel(ctx)
	defer cancel()
	req, _ := http.NewRequestWithContext(sctx, "GET", xAPIBase+"/2/activity/stream", nil)
	req.Header.Set("Authorization", "Bearer "+s.Bearer)
	res, err := xStreamClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		b, _ := io.ReadAll(io.LimitReader(res.Body, 1<<16))
		return &xAPIError{Status: res.StatusCode, Msg: xErrText(b)}
	}
	onConnected()

	// 無通信の見張り
	idleDur := xStreamIdle
	idle := time.NewTimer(idleDur)
	defer idle.Stop()
	alive := make(chan struct{}, 1)
	go func() {
		for {
			select {
			case <-sctx.Done():
				return
			case <-alive:
				if !idle.Stop() {
					select {
					case <-idle.C:
					default:
					}
				}
				idle.Reset(idleDur)
			case <-idle.C:
				log.Printf("x: stream idle, reconnect")
				cancel()
				return
			}
		}
	}()

	sc := bufio.NewScanner(res.Body)
	sc.Buffer(make([]byte, 64<<10), 4<<20)
	for sc.Scan() {
		select {
		case alive <- struct{}{}:
		default:
		}
		line := bytes.TrimSpace(sc.Bytes())
		if len(line) == 0 {
			continue // キープアライブ
		}
		if err := handleXLine(line, s.UserID, hub, onEvent); err != nil {
			return err
		}
	}
	if err := sc.Err(); err != nil {
		return err
	}
	if sctx.Err() != nil && ctx.Err() == nil {
		return errors.New("しばらく何も届かないので再接続")
	}
	return errors.New("ストリームが閉じられました")
}

func handleXLine(line []byte, ownerID string, hub *Hub, onEvent func(string)) error {
	var env xEnvelope
	if err := json.Unmarshal(line, &env); err != nil {
		log.Printf("x: bad line (%d bytes)", len(line))
		return nil
	}
	if env.Data == nil {
		if len(env.Errors) > 0 {
			e := env.Errors[0]
			msg := e.Detail
			if msg == "" {
				msg = e.Message
			}
			if msg == "" {
				msg = e.Title
			}
			return fmt.Errorf("ストリームのエラー: %s", msg)
		}
		return nil
	}
	switch env.Data.EventType {
	case "broadcast.chat":
		var p xChatPayload
		if json.Unmarshal(env.Data.Payload, &p) != nil || p.MessageID == "" {
			return nil
		}
		m := xToChat(p, env.Data.CreatedAt, ownerID)
		hub.PublishChat(m)
	case "broadcast.chat.remove":
		var p struct {
			MessageID string `json:"message_id"`
		}
		if json.Unmarshal(env.Data.Payload, &p) == nil && p.MessageID != "" {
			hub.RemoveChat("x", p.MessageID)
		}
	default:
		// アプリの連携解除の通知(OAuthイベント)。名前が分からないので oauth を含むものを扱う
		if strings.Contains(env.Data.EventType, "oauth") || strings.Contains(env.Data.EventType, "revoke") {
			onEvent("revoked")
			return errXRevoked
		}
	}
	return nil
}

func xToChat(p xChatPayload, createdAt, ownerID string) ChatMsg {
	a := p.Author.Data
	name := a.Name
	if name == "" {
		name = a.Username
	}
	m := ChatMsg{
		Src:   "x",
		ID:    p.MessageID,
		Kind:  "chat",
		Name:  name,
		Photo: a.ProfileImageURL,
		Parts: []Part{{T: "text", V: p.Message}},
		TS:    time.Now().UnixMilli(),
	}
	if t, err := time.Parse(time.RFC3339, createdAt); err == nil {
		m.TS = t.UnixMilli()
	}
	if a.ID != "" && a.ID == ownerID {
		m.Badges = append(m.Badges, "owner")
	}
	if p.IsMod {
		m.Badges = append(m.Badges, "moderator")
	}
	if p.IsSub {
		m.Badges = append(m.Badges, "member")
	}
	if a.Verified {
		m.Badges = append(m.Badges, "verified")
	}
	return m
}
