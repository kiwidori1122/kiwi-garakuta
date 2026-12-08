package main

// Twitchのチャットを匿名(justinfan)で読む。ログインやトークンは不要。

import (
	"bufio"
	"context"
	"crypto/tls"
	"fmt"
	"log"
	"math/rand"
	"net"
	"sort"
	"strconv"
	"strings"
	"time"
)

var twitchAddr = "irc.chat.twitch.tv:6697"
var twitchUseTLS = true

func runTwitch(ctx context.Context, cfg Config, hub *Hub, status func(SourceStatus)) {
	ch := cfg.TwitchChannel
	if ch == "" {
		status(SourceStatus{State: "off", Detail: "未設定"})
		return
	}
	backoff := 2 * time.Second
	for ctx.Err() == nil {
		status(SourceStatus{State: "connecting", Detail: "接続中", Target: ch})
		err := twitchSession(ctx, ch, hub, func() {
			backoff = 2 * time.Second
			status(SourceStatus{State: "live", Detail: "受信中", Target: ch})
		})
		if ctx.Err() != nil {
			return
		}
		log.Printf("twitch: %v", err)
		status(SourceStatus{State: "error", Detail: "再接続中: " + err.Error(), Target: ch})
		if !sleepCtx(ctx, backoff) {
			return
		}
		if backoff < 60*time.Second {
			backoff *= 2
		}
	}
}

func twitchSession(ctx context.Context, channel string, hub *Hub, onJoined func()) error {
	d := net.Dialer{Timeout: 15 * time.Second}
	var conn net.Conn
	var err error
	if twitchUseTLS {
		conn, err = tls.DialWithDialer(&d, "tcp", twitchAddr, &tls.Config{ServerName: "irc.chat.twitch.tv"})
	} else {
		conn, err = d.DialContext(ctx, "tcp", twitchAddr)
	}
	if err != nil {
		return err
	}
	defer conn.Close()
	go func() {
		<-ctx.Done()
		conn.Close()
	}()

	nick := fmt.Sprintf("justinfan%d", 10000+rand.Intn(80000))
	fmt.Fprintf(conn, "CAP REQ :twitch.tv/tags twitch.tv/commands\r\n")
	fmt.Fprintf(conn, "PASS SCHMOOPIIE\r\n")
	fmt.Fprintf(conn, "NICK %s\r\n", nick)
	fmt.Fprintf(conn, "JOIN #%s\r\n", channel)

	r := bufio.NewReaderSize(conn, 64<<10)
	for {
		conn.SetReadDeadline(time.Now().Add(6 * time.Minute))
		line, err := r.ReadString('\n')
		if err != nil {
			return err
		}
		line = strings.TrimRight(line, "\r\n")
		if strings.HasPrefix(line, "PING") {
			fmt.Fprintf(conn, "PONG%s\r\n", strings.TrimPrefix(line, "PING"))
			continue
		}
		msg := parseIRC(line)
		switch msg.command {
		case "JOIN", "ROOMSTATE":
			onJoined()
		case "RECONNECT":
			return fmt.Errorf("Twitchから再接続の指示")
		case "NOTICE":
			if strings.Contains(msg.trailing, "Login") {
				return fmt.Errorf("NOTICE: %s", msg.trailing)
			}
		case "PRIVMSG":
			if m := twitchToChat(msg); m != nil {
				hub.PublishChat(*m)
			}
		case "USERNOTICE":
			if m := twitchNotice(msg); m != nil {
				hub.PublishChat(*m)
			}
		}
	}
}

type ircMsg struct {
	tags     map[string]string
	prefix   string
	command  string
	params   []string
	trailing string
}

func parseIRC(line string) ircMsg {
	m := ircMsg{tags: map[string]string{}}
	if strings.HasPrefix(line, "@") {
		sp := strings.IndexByte(line, ' ')
		if sp < 0 {
			return m
		}
		for _, kv := range strings.Split(line[1:sp], ";") {
			k, v, _ := strings.Cut(kv, "=")
			m.tags[k] = unescapeTag(v)
		}
		line = line[sp+1:]
	}
	if strings.HasPrefix(line, ":") {
		sp := strings.IndexByte(line, ' ')
		if sp < 0 {
			return m
		}
		m.prefix = line[1:sp]
		line = line[sp+1:]
	}
	if i := strings.Index(line, " :"); i >= 0 {
		m.trailing = line[i+2:]
		line = line[:i]
	}
	f := strings.Fields(line)
	if len(f) > 0 {
		m.command = f[0]
		m.params = f[1:]
	}
	return m
}

func unescapeTag(v string) string {
	if !strings.Contains(v, `\`) {
		return v
	}
	var b strings.Builder
	for i := 0; i < len(v); i++ {
		if v[i] == '\\' && i+1 < len(v) {
			i++
			switch v[i] {
			case 's':
				b.WriteByte(' ')
			case ':':
				b.WriteByte(';')
			case 'r':
				b.WriteByte('\r')
			case 'n':
				b.WriteByte('\n')
			default:
				b.WriteByte(v[i])
			}
			continue
		}
		b.WriteByte(v[i])
	}
	return b.String()
}

func twitchToChat(msg ircMsg) *ChatMsg {
	text := msg.trailing
	kind := "chat"
	// /me
	if strings.HasPrefix(text, "\x01ACTION ") && strings.HasSuffix(text, "\x01") {
		text = strings.TrimSuffix(strings.TrimPrefix(text, "\x01ACTION "), "\x01")
	}
	name := msg.tags["display-name"]
	if name == "" {
		name, _, _ = strings.Cut(msg.prefix, "!")
	}
	m := &ChatMsg{
		Src:   "tw",
		ID:    msg.tags["id"],
		Kind:  kind,
		Name:  name,
		Color: msg.tags["color"],
		Parts: twitchParts(text, msg.tags["emotes"]),
		TS:    time.Now().UnixMilli(),
	}
	if ts, err := strconv.ParseInt(msg.tags["tmi-sent-ts"], 10, 64); err == nil {
		m.TS = ts
	}
	if bits := msg.tags["bits"]; bits != "" {
		m.Kind = "paid"
		m.Paid = bits + " ビッツ"
	}
	m.Badges = twitchBadges(msg.tags["badges"])
	return m
}

func twitchNotice(msg ircMsg) *ChatMsg {
	sys := msg.tags["system-msg"]
	if sys == "" {
		return nil
	}
	parts := []Part{{T: "text", V: sys}}
	if msg.trailing != "" {
		parts = append(parts, Part{T: "text", V: " / "})
		parts = append(parts, twitchParts(msg.trailing, msg.tags["emotes"])...)
	}
	m := &ChatMsg{
		Src: "tw", ID: msg.tags["id"], Kind: "member",
		Name: msg.tags["display-name"], Color: msg.tags["color"],
		Parts: parts, TS: time.Now().UnixMilli(),
		Badges: twitchBadges(msg.tags["badges"]),
	}
	if msg.tags["msg-id"] == "raid" {
		m.Kind = "system"
	}
	return m
}

func twitchBadges(s string) []string {
	var out []string
	for _, b := range strings.Split(s, ",") {
		name, _, _ := strings.Cut(b, "/")
		switch name {
		case "broadcaster":
			out = append(out, "owner")
		case "moderator":
			out = append(out, "moderator")
		case "vip":
			out = append(out, "vip")
		case "subscriber", "founder":
			out = append(out, "member")
		}
	}
	return out
}

// emotesタグ(例: 25:0-4,12-16/1902:6-10)の位置は文字(コードポイント)単位
func twitchParts(text, emotes string) []Part {
	type rng struct {
		start, end int
		id         string
	}
	var rs []rng
	if emotes != "" {
		for _, e := range strings.Split(emotes, "/") {
			id, pos, ok := strings.Cut(e, ":")
			if !ok {
				continue
			}
			for _, p := range strings.Split(pos, ",") {
				a, b, ok := strings.Cut(p, "-")
				if !ok {
					continue
				}
				s, err1 := strconv.Atoi(a)
				t, err2 := strconv.Atoi(b)
				if err1 == nil && err2 == nil && s <= t {
					rs = append(rs, rng{s, t, id})
				}
			}
		}
	}
	runes := []rune(text)
	if len(rs) == 0 {
		return []Part{{T: "text", V: text}}
	}
	sort.Slice(rs, func(i, j int) bool { return rs[i].start < rs[j].start })
	var parts []Part
	cur := 0
	for _, r := range rs {
		if r.start < cur || r.end >= len(runes) {
			continue
		}
		if r.start > cur {
			parts = append(parts, Part{T: "text", V: string(runes[cur:r.start])})
		}
		parts = append(parts, Part{
			T:   "img",
			V:   "https://static-cdn.jtvnw.net/emoticons/v2/" + r.id + "/default/dark/2.0",
			Alt: string(runes[r.start : r.end+1]),
		})
		cur = r.end + 1
	}
	if cur < len(runes) {
		parts = append(parts, Part{T: "text", V: string(runes[cur:])})
	}
	return parts
}
