package main

// YouTubeのライブチャットを、ポップアウトのチャット欄と同じ仕組み(youtubei/v1/live_chat)で読む。
// APIキーやログインは使わず、Data APIのクォータも消費しない。

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

var httpClient = &http.Client{Timeout: 20 * time.Second}

// テスト用に差し替えられるようにしておく
var youtubeBase = "https://www.youtube.com"

func ytGet(ctx context.Context, u string) (string, error) {
	req, _ := http.NewRequestWithContext(ctx, "GET", u, nil)
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept-Language", "ja,en;q=0.8")
	// 同意画面(主にEU向け)を避ける
	req.AddCookie(&http.Cookie{Name: "CONSENT", Value: "YES+cb"})
	resp, err := httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return "", err
	}
	if resp.StatusCode != 200 {
		return "", fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return string(b), nil
}

var (
	reCanonical = regexp.MustCompile(`<link rel="canonical" href="https://www\.youtube\.com/watch\?v=([A-Za-z0-9_-]{11})"`)
	reClientVer = regexp.MustCompile(`"INNERTUBE_CONTEXT_CLIENT_VERSION":"([^"]+)"`)
	reAPIKey    = regexp.MustCompile(`"INNERTUBE_API_KEY":"([^"]+)"`)
)

// チャンネルの /live を開いて、配信中(または待機中)の動画IDを探す
func findLiveVideoID(ctx context.Context, handle string) (string, error) {
	if handle == "" {
		return "", errors.New("YouTubeのチャンネルが未設定")
	}
	body, err := ytGet(ctx, youtubeBase+"/"+handle+"/live")
	if err != nil {
		return "", err
	}
	m := reCanonical.FindStringSubmatch(body)
	if m == nil {
		return "", nil // 配信していない
	}
	// 配信中か待機所のときだけ扱う(過去の動画にリダイレクトされた場合は除く)
	live := strings.Contains(body, `"isLive":true`) || strings.Contains(body, `"isLiveNow":true`) ||
		strings.Contains(body, `"isUpcoming":true`)
	if !live {
		return "", nil
	}
	return m[1], nil
}

// JSONの値をHTMLの中から取り出す(例: ytInitialData)
func extractJSONAfter(body string, markers ...string) (map[string]any, error) {
	for _, mk := range markers {
		i := strings.Index(body, mk)
		if i < 0 {
			continue
		}
		rest := body[i+len(mk):]
		j := strings.Index(rest, "{")
		if j < 0 {
			continue
		}
		dec := json.NewDecoder(strings.NewReader(rest[j:]))
		var v map[string]any
		if err := dec.Decode(&v); err == nil {
			return v, nil
		}
	}
	return nil, errors.New("ytInitialData が見つからない")
}

// map/配列を順にたどる小物
func dig(v any, path ...any) any {
	for _, p := range path {
		switch k := p.(type) {
		case string:
			m, ok := v.(map[string]any)
			if !ok {
				return nil
			}
			v = m[k]
		case int:
			a, ok := v.([]any)
			if !ok || k >= len(a) {
				return nil
			}
			v = a[k]
		}
	}
	return v
}

func digStr(v any, path ...any) string {
	s, _ := dig(v, path...).(string)
	return s
}

func digArr(v any, path ...any) []any {
	a, _ := dig(v, path...).([]any)
	return a
}

// continuation と次に問い合わせるまでの待ち時間を取り出す
func pickContinuation(conts []any) (string, int) {
	for _, c := range conts {
		for _, k := range []string{"invalidationContinuationData", "timedContinuationData", "reloadContinuationData", "liveChatReplayContinuationData"} {
			if s := digStr(c, k, "continuation"); s != "" {
				ms := 0
				if f, ok := dig(c, k, "timeoutMs").(float64); ok {
					ms = int(f)
				}
				return s, ms
			}
		}
	}
	return "", 0
}

type ytSession struct {
	videoID   string
	clientVer string
	apiKey    string
	cont      string
}

func openChat(ctx context.Context, videoID string) (*ytSession, []any, error) {
	body, err := ytGet(ctx, youtubeBase+"/live_chat?is_popout=1&v="+url.QueryEscape(videoID))
	if err != nil {
		return nil, nil, err
	}
	data, err := extractJSONAfter(body, `window["ytInitialData"] = `, `var ytInitialData = `, `ytInitialData = `)
	if err != nil {
		if strings.Contains(body, "liveChatRenderer") {
			return nil, nil, err
		}
		return nil, nil, errors.New("チャットが開けない(チャットがオフ、または配信が非公開)")
	}
	lc := dig(data, "contents", "liveChatRenderer")
	if lc == nil {
		msg := digStr(data, "contents", "messageRenderer", "text", "runs", 0, "text")
		if msg == "" {
			msg = "チャットが開けない"
		}
		return nil, nil, errors.New(msg)
	}
	cont, _ := pickContinuation(digArr(lc, "continuations"))
	if cont == "" {
		return nil, nil, errors.New("continuation が見つからない")
	}
	s := &ytSession{videoID: videoID, cont: cont, clientVer: "2.20241201.00.00"}
	if m := reClientVer.FindStringSubmatch(body); m != nil {
		s.clientVer = m[1]
	}
	if m := reAPIKey.FindStringSubmatch(body); m != nil {
		s.apiKey = m[1]
	}
	return s, digArr(lc, "actions"), nil
}

func (s *ytSession) poll(ctx context.Context) ([]any, int, error) {
	u := youtubeBase + "/youtubei/v1/live_chat/get_live_chat?prettyPrint=false"
	if s.apiKey != "" {
		u += "&key=" + url.QueryEscape(s.apiKey)
	}
	payload := map[string]any{
		"context": map[string]any{"client": map[string]any{
			"clientName": "WEB", "clientVersion": s.clientVer, "hl": "ja", "gl": "JP",
		}},
		"continuation": s.cont,
	}
	pb, _ := json.Marshal(payload)
	req, _ := http.NewRequestWithContext(ctx, "POST", u, bytes.NewReader(pb))
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept-Language", "ja,en;q=0.8")
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, 0, err
	}
	if resp.StatusCode != 200 {
		return nil, 0, fmt.Errorf("get_live_chat HTTP %d", resp.StatusCode)
	}
	var data map[string]any
	if err := json.Unmarshal(b, &data); err != nil {
		return nil, 0, err
	}
	lcc := dig(data, "continuationContents", "liveChatContinuation")
	if lcc == nil {
		return nil, 0, errEnded
	}
	cont, ms := pickContinuation(digArr(lcc, "continuations"))
	if cont == "" {
		return digArr(lcc, "actions"), 0, errEnded
	}
	s.cont = cont
	return digArr(lcc, "actions"), ms, nil
}

var errEnded = errors.New("チャットが終了した")

// YouTubeのアクション1件をChatMsgにする。対象外ならnil
func parseYTAction(act any) *ChatMsg {
	item := dig(act, "addChatItemAction", "item")
	if item == nil {
		return nil
	}
	if r := dig(item, "liveChatTextMessageRenderer"); r != nil {
		m := ytBase(r)
		m.Kind = "chat"
		m.Parts = ytRuns(digArr(r, "message", "runs"))
		return m
	}
	if r := dig(item, "liveChatPaidMessageRenderer"); r != nil {
		m := ytBase(r)
		m.Kind = "paid"
		m.Paid = digStr(r, "purchaseAmountText", "simpleText")
		m.Parts = ytRuns(digArr(r, "message", "runs"))
		return m
	}
	if r := dig(item, "liveChatPaidStickerRenderer"); r != nil {
		m := ytBase(r)
		m.Kind = "paid"
		m.Paid = digStr(r, "purchaseAmountText", "simpleText")
		if st := digStr(r, "sticker", "thumbnails", 0, "url"); st != "" {
			m.Parts = []Part{{T: "img", V: fixURL(st), Alt: "ステッカー"}}
		}
		return m
	}
	if r := dig(item, "liveChatMembershipItemRenderer"); r != nil {
		m := ytBase(r)
		m.Kind = "member"
		parts := ytRuns(digArr(r, "headerSubtext", "runs"))
		if len(parts) == 0 {
			if s := digStr(r, "headerSubtext", "simpleText"); s != "" {
				parts = []Part{{T: "text", V: s}}
			}
		}
		if body := ytRuns(digArr(r, "message", "runs")); len(body) > 0 {
			parts = append(parts, Part{T: "text", V: " / "})
			parts = append(parts, body...)
		}
		m.Parts = parts
		return m
	}
	if r := dig(item, "liveChatSponsorshipsGiftPurchaseAnnouncementRenderer"); r != nil {
		h := dig(r, "header", "liveChatSponsorshipsHeaderRenderer")
		m := &ChatMsg{Src: "yt", Kind: "member", ID: digStr(r, "id")}
		m.Name = digStr(h, "authorName", "simpleText")
		m.Photo = fixURL(digStr(h, "authorPhoto", "thumbnails", 0, "url"))
		m.Parts = ytRuns(digArr(h, "primaryText", "runs"))
		m.TS = ytTS(r)
		return m
	}
	return nil
}

func ytBase(r any) *ChatMsg {
	m := &ChatMsg{Src: "yt", ID: digStr(r, "id")}
	m.Name = digStr(r, "authorName", "simpleText")
	thumbs := digArr(r, "authorPhoto", "thumbnails")
	if len(thumbs) > 0 {
		m.Photo = fixURL(digStr(thumbs[len(thumbs)-1], "url"))
	}
	for _, b := range digArr(r, "authorBadges") {
		br := dig(b, "liveChatAuthorBadgeRenderer")
		switch digStr(br, "icon", "iconType") {
		case "OWNER":
			m.Badges = append(m.Badges, "owner")
		case "MODERATOR":
			m.Badges = append(m.Badges, "moderator")
		case "VERIFIED":
			m.Badges = append(m.Badges, "verified")
		default:
			if dig(br, "customThumbnail") != nil {
				m.Badges = append(m.Badges, "member")
			}
		}
	}
	m.TS = ytTS(r)
	return m
}

func ytTS(r any) int64 {
	if s := digStr(r, "timestampUsec"); s != "" {
		if n, err := strconv.ParseInt(s, 10, 64); err == nil {
			return n / 1000
		}
	}
	return time.Now().UnixMilli()
}

func ytRuns(runs []any) []Part {
	var parts []Part
	for _, r := range runs {
		if t := digStr(r, "text"); t != "" {
			parts = append(parts, Part{T: "text", V: t})
			continue
		}
		if e := dig(r, "emoji"); e != nil {
			alt := digStr(e, "shortcuts", 0)
			if alt == "" {
				alt = digStr(e, "emojiId")
			}
			imgs := digArr(e, "image", "thumbnails")
			isCustom, _ := dig(e, "isCustomEmoji").(bool)
			if !isCustom && digStr(e, "emojiId") != "" && !strings.Contains(digStr(e, "emojiId"), "/") {
				// 普通の絵文字は文字のまま
				parts = append(parts, Part{T: "text", V: digStr(e, "emojiId")})
				continue
			}
			if len(imgs) > 0 {
				parts = append(parts, Part{T: "img", V: fixURL(digStr(imgs[len(imgs)-1], "url")), Alt: alt})
			} else {
				parts = append(parts, Part{T: "text", V: alt})
			}
		}
	}
	return parts
}

func fixURL(u string) string {
	if strings.HasPrefix(u, "//") {
		return "https:" + u
	}
	return u
}

func runYouTube(ctx context.Context, cfg Config, hub *Hub, status func(SourceStatus)) {
	if cfg.YouTubeHandle == "" && cfg.YouTubeVideoID == "" {
		status(SourceStatus{State: "off", Detail: "未設定"})
		return
	}
	for ctx.Err() == nil {
		videoID := cfg.YouTubeVideoID
		if videoID == "" {
			status(SourceStatus{State: "searching", Detail: "配信を探しています", Target: cfg.YouTubeHandle})
			id, err := findLiveVideoID(ctx, cfg.YouTubeHandle)
			if err != nil {
				log.Printf("yt find: %v", err)
				status(SourceStatus{State: "searching", Detail: "配信を探しています(" + err.Error() + ")", Target: cfg.YouTubeHandle})
			}
			if id == "" {
				if !sleepCtx(ctx, 20*time.Second) {
					return
				}
				continue
			}
			videoID = id
		}

		status(SourceStatus{State: "connecting", Detail: "チャットに接続中", Target: videoID})
		sess, initial, err := openChat(ctx, videoID)
		if err != nil {
			log.Printf("yt open %s: %v", videoID, err)
			status(SourceStatus{State: "error", Detail: err.Error(), Target: videoID})
			if !sleepCtx(ctx, 15*time.Second) {
				return
			}
			continue
		}
		for _, a := range initial {
			if m := parseYTAction(a); m != nil {
				hub.PublishChat(*m)
			}
		}
		status(SourceStatus{State: "live", Detail: "受信中", Target: videoID})
		log.Printf("yt connected %s", videoID)

		fails := 0
		for ctx.Err() == nil {
			acts, ms, err := sess.poll(ctx)
			for _, a := range acts {
				if m := parseYTAction(a); m != nil {
					hub.PublishChat(*m)
				}
			}
			if errors.Is(err, errEnded) {
				log.Printf("yt chat ended %s", videoID)
				status(SourceStatus{State: "searching", Detail: "チャットが終了しました", Target: videoID})
				break
			}
			if err != nil {
				if ctx.Err() != nil {
					return
				}
				fails++
				log.Printf("yt poll: %v", err)
				status(SourceStatus{State: "error", Detail: "再接続中: " + err.Error(), Target: videoID})
				if fails >= 5 {
					break // 開き直す
				}
				if !sleepCtx(ctx, time.Duration(fails)*2*time.Second) {
					return
				}
				continue
			}
			if fails > 0 {
				fails = 0
				status(SourceStatus{State: "live", Detail: "受信中", Target: videoID})
			}
			wait := time.Duration(ms) * time.Millisecond
			if wait < 1500*time.Millisecond {
				wait = 1500 * time.Millisecond
			}
			if wait > 5*time.Second {
				wait = 5 * time.Second
			}
			if !sleepCtx(ctx, wait) {
				return
			}
		}
		if !sleepCtx(ctx, 5*time.Second) {
			return
		}
	}
}
