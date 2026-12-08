package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestXIngest(t *testing.T) {
	dir := t.TempDir()
	app := &App{dir: dir, hub: NewHub(), cfg: Config{Port: 18765}, xs: newXState(dir)}
	h := app.routes()
	ch, _ := app.hub.Subscribe()
	do := func(body string, hdr map[string]string) int {
		req := httptest.NewRequest("POST", "http://127.0.0.1:18765/api/x/ingest", strings.NewReader(body))
		for k, v := range hdr {
			req.Header.Set(k, v)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Code
	}
	ext := map[string]string{"X-Kiwi-Hub": "1", "Origin": "chrome-extension://abcdef", "Content-Type": "application/json"}
	if c := do(`{"messages":[{"name":"a","text":"b"}]}`, map[string]string{"Origin": "chrome-extension://x"}); c != 403 {
		t.Fatalf("no header: %d", c)
	}
	if c := do(`{"messages":[{"name":"a","text":"b"}]}`, map[string]string{"X-Kiwi-Hub": "1", "Origin": "https://evil.example"}); c != 403 {
		t.Fatalf("web origin: %d", c)
	}
	body := `{"page":"live-studio","messages":[
	  {"id":"111","name":"見る人","user":"miru","photo":"https://pbs.twimg.com/profile_images/1/a.jpg","text":"こんばんは","ts":1796742000000},
	  {"id":"111","name":"見る人","text":"こんばんは","ts":1796742000000},
	  {"name":"IDなし","text":"ハッシュで重複判定","ts":5},
	  {"name":"IDなし","text":"ハッシュで重複判定","ts":5},
	  {"id":"222","name":"悪い画像","photo":"https://evil.example/a.png","text":"x","badges":["owner","admin"]},
	  {"id":"333","name":"","text":"名前なしは捨てる"}]}`
	if c := do(body, ext); c != 200 {
		t.Fatalf("ingest: %d", c)
	}
	got := readChats(t, ch, 3)
	if got[0]["src"] != "x" || got[0]["id"] != "e:111" || got[0]["photo"] == nil || got[0]["ts"].(float64) != 1796742000000 {
		t.Fatalf("msg1: %v", got[0])
	}
	if got[1]["name"] != "IDなし" || !strings.HasPrefix(got[1]["id"].(string), "e:h") {
		t.Fatalf("msg2: %v", got[1])
	}
	if _, ok := got[2]["photo"]; ok {
		t.Fatalf("foreign photo kept: %v", got[2])
	}
	if b, _ := json.Marshal(got[2]["badges"]); string(b) != `["owner"]` {
		t.Fatalf("badges: %s", b)
	}
	select {
	case b := <-ch:
		var m map[string]any
		json.Unmarshal(b, &m)
		if m["type"] == "chat" {
			t.Fatalf("extra chat: %s", b)
		}
	case <-time.After(100 * time.Millisecond):
	}
	// 状態: 拡張から受信中
	st := app.statusPayload()["x"].(SourceStatus)
	if st.State != "live" || !strings.Contains(st.Detail, "拡張") {
		t.Fatalf("status: %+v", st)
	}
	// 削除
	if c := do(`{"removes":["111"]}`, ext); c != 200 {
		t.Fatalf("remove: %d", c)
	}
	if rm := readType(t, ch, "remove"); rm["id"] != "e:111" {
		t.Fatalf("remove: %v", rm)
	}
	// LANのポートでは受け付けない
	ov := app.overlayHandler()
	req := httptest.NewRequest("POST", "http://192.0.2.10:18766/api/x/ingest", strings.NewReader(body))
	for k, v := range ext {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	ov.ServeHTTP(rec, req)
	if rec.Code != 404 {
		t.Fatalf("overlay port ingest: %d", rec.Code)
	}
	// 大きすぎる・多すぎるのは拒否
	big := `{"messages":[` + strings.Repeat(`{"name":"a","text":"b"},`, 250) + `{"name":"a","text":"b"}]}`
	if c := do(big, ext); c != 400 {
		t.Fatalf("too many: %d", c)
	}
}
