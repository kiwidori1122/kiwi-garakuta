--[[
  kiwi_stream_hub.lua  (配信まとめパネル用 OBSスクリプト)

  - Twitchへの送信を自前で行う(obs-multi-rtmp の Twitch ターゲットの代わり)
      横のキャンバスをそのまま NVENC H.264 で別にエンコードして送る
  - パネル(補助プログラム)からの指示(キー変更・開始・停止)を twitch_cmd.json で受け取る
  - 状態を twitch_status.json に書く(パネルの「Twitch」ランプ用)
  - OBS起動時に補助プログラム kiwi_hub_helper.exe を立ち上げる
  - X(Twitter)への送信も行う。横の配信(OBS本体)のエンコーダをそのまま共有するので、
    エンコードは増えない。指示は同じ twitch_cmd.json(action が x で始まるもの)、
    状態は twitch_status.json の x_ で始まる項目に書く

  置き場所: kiwi_hub_helper.exe と同じフォルダ(パスは半角英数字だけにする)
]]

obs = obslua

local S = {
  settings = nil,
  dir = "",
  output = nil,
  service = nil,
  venc = nil,
  aenc = nil,
  want = false,          -- 送信しているはずか
  started_at = 0,
  down_ticks = 0,
  last_error = "",
  last_cmd_id = 0,
  encoder_id = "",
}

-- X(Twitter)用。出力は開始のたびに作り、止まったら捨てる(共有しているエンコーダを持ち続けないため)
local X = {
  output = nil,
  service = nil,
  own_venc = nil,   -- 横がまだ一度も配信していないとき用の、X専用エンコーダ
  own_aenc = nil,
  want = false,
  down_ticks = 0,
  last_error = "",
  started_at = 0,   -- 接続中(まだ active にならない)の間は止まった扱いにしない
}

local DEFAULT_SERVER = "rtmp://ingest.global-contribute.live-video.net/app"
local DEFAULT_GPU = 0 -- グラボが2枚以上あるPCは、スクリプトの設定で変える

local function log(msg)
  obs.script_log(obs.LOG_INFO, "[kiwi_stream_hub] " .. msg)
end

local function get_s(k) return obs.obs_data_get_string(S.settings, k) end
local function get_i(k) return obs.obs_data_get_int(S.settings, k) end
local function get_b(k) return obs.obs_data_get_bool(S.settings, k) end

-- ---------------------------------------------------------------------------
-- 説明と設定画面(ツール → スクリプト)
-- ---------------------------------------------------------------------------
function script_description()
  return [[<b>配信まとめパネル（Twitch送信＋補助プログラム起動）</b><br>
横の配信をTwitchにも送ります。開始・停止とキーの変更は「配信まとめパネル」から行えます。<br>
X（Twitter）にも送れます（横の配信のエンコーダを共有するので負荷は増えません）。<br>
obs-multi-rtmp（同時配信ドック）の Twitch / X ターゲットは、二重に送らないよう削除するか同期をオフにしてください。]]
end

function script_properties()
  local p = obs.obs_properties_create()
  obs.obs_properties_add_text(p, "key", "Twitchのストリームキー", obs.OBS_TEXT_PASSWORD)
  obs.obs_properties_add_text(p, "server", "Twitchのサーバー", obs.OBS_TEXT_DEFAULT)
  obs.obs_properties_add_int(p, "bitrate", "ビットレート (kbps)", 1000, 8500, 100)
  obs.obs_properties_add_int(p, "gpu", "NVENCのGPU番号（グラボが1枚なら 0）", 0, 7, 1)
  obs.obs_properties_add_bool(p, "sync", "OBSの配信開始・終了に合わせてTwitchも開始・終了する")
  obs.obs_properties_add_bool(p, "launch_helper", "OBS起動時に補助プログラムを起動する")
  obs.obs_properties_add_text(p, "x_server", "XのサーバーURL (Live StudioのRTMPS/RTMP URL)", obs.OBS_TEXT_DEFAULT)
  obs.obs_properties_add_text(p, "x_key", "Xのストリームキー", obs.OBS_TEXT_PASSWORD)
  obs.obs_properties_add_bool(p, "x_sync", "OBSの配信開始・終了に合わせてXも開始・終了する")
  return p
end

function script_defaults(s)
  obs.obs_data_set_default_string(s, "server", DEFAULT_SERVER)
  obs.obs_data_set_default_int(s, "bitrate", 6000)
  obs.obs_data_set_default_int(s, "gpu", DEFAULT_GPU)
  obs.obs_data_set_default_bool(s, "sync", true)
  obs.obs_data_set_default_bool(s, "launch_helper", true)
  obs.obs_data_set_default_bool(s, "x_sync", true)
end

function script_update(s)
  S.settings = s
  apply_settings()
end

-- ---------------------------------------------------------------------------
-- エンコーダ・出力
-- ---------------------------------------------------------------------------
local function video_settings()
  local d = obs.obs_data_create()
  obs.obs_data_set_string(d, "rate_control", "CBR")
  obs.obs_data_set_int(d, "bitrate", get_i("bitrate"))
  obs.obs_data_set_int(d, "keyint_sec", 2)
  -- 新しいNVENC(OBS 31以降)と古いNVENCの両方の名前で入れておく(使われない方は無視される)
  obs.obs_data_set_string(d, "preset", "p5")
  obs.obs_data_set_string(d, "preset2", "p5")
  obs.obs_data_set_string(d, "tune", "hq")
  obs.obs_data_set_string(d, "multipass", "qres")
  obs.obs_data_set_string(d, "profile", "high")
  obs.obs_data_set_bool(d, "lookahead", false)
  obs.obs_data_set_bool(d, "adaptive_quantization", true)
  obs.obs_data_set_bool(d, "psycho_aq", true)
  obs.obs_data_set_int(d, "bf", 2)
  -- GPU番号: 古いNVENCは "gpu"、OBS 31以降は "device"。
  -- OBSの描画GPUと違うGPUを "device" で指定すると、OBSが自動で
  -- テクスチャ共有をやめて通常の受け渡しに切り替える(横の配信と同じ動き)。
  -- "device" が無いと描画GPUの画面を別GPUで直接開こうとして失敗し、すぐ切断される
  obs.obs_data_set_int(d, "gpu", get_i("gpu"))
  obs.obs_data_set_int(d, "device", get_i("gpu"))
  return d
end

local function service_settings()
  local d = obs.obs_data_create()
  local server = get_s("server")
  if server == nil or server == "" then server = DEFAULT_SERVER end
  obs.obs_data_set_string(d, "server", server)
  obs.obs_data_set_string(d, "key", get_s("key"))
  obs.obs_data_set_bool(d, "use_auth", false)
  return d
end

local function ensure_objects()
  if S.output ~= nil then return true end

  local vs = video_settings()
  for _, id in ipairs({ "obs_nvenc_h264_tex", "jim_nvenc", "ffmpeg_nvenc", "obs_x264" }) do -- NVIDIA以外のPCはCPU(x264)
    S.venc = obs.obs_video_encoder_create(id, "kiwi_twitch_video", vs, nil)
    if S.venc ~= nil then
      S.encoder_id = id
      break
    end
  end
  obs.obs_data_release(vs)
  if S.venc == nil then
    S.last_error = "エンコーダを作れません"
    log(S.last_error)
    return false
  end
  obs.obs_encoder_set_video(S.venc, obs.obs_get_video())

  local as = obs.obs_data_create()
  obs.obs_data_set_int(as, "bitrate", 192)
  S.aenc = obs.obs_audio_encoder_create("ffmpeg_aac", "kiwi_twitch_audio", as, 0, nil) -- 0 = トラック1
  obs.obs_data_release(as)
  if S.aenc == nil then
    S.last_error = "音声エンコーダを作れません"
    log(S.last_error)
    return false
  end
  obs.obs_encoder_set_audio(S.aenc, obs.obs_get_audio())

  local ss = service_settings()
  S.service = obs.obs_service_create("rtmp_custom", "kiwi_twitch_service", ss, nil)
  obs.obs_data_release(ss)

  S.output = obs.obs_output_create("rtmp_output", "kiwi_twitch_output", nil, nil)
  if S.output == nil or S.service == nil then
    S.last_error = "出力を作れません"
    log(S.last_error)
    return false
  end
  obs.obs_output_set_video_encoder(S.output, S.venc)
  obs.obs_output_set_audio_encoder(S.output, S.aenc, 0)
  obs.obs_output_set_service(S.output, S.service)
  obs.obs_output_set_reconnect_settings(S.output, 30, 5)
  log("出力を作成しました (encoder=" .. S.encoder_id .. ")")
  return true
end

local function is_active()
  return S.output ~= nil and obs.obs_output_active(S.output)
end

local function is_reconnecting()
  if S.output == nil then return false end
  local ok, r = pcall(obs.obs_output_reconnecting, S.output)
  return ok and r == true
end

-- 送信していないときだけ設定を反映する(配信中の変更は次の開始から)
function apply_settings()
  if S.output == nil or is_active() then return end
  local vs = video_settings()
  obs.obs_encoder_update(S.venc, vs)
  obs.obs_data_release(vs)
  local ss = service_settings()
  obs.obs_service_update(S.service, ss)
  obs.obs_data_release(ss)
end

local function start_twitch()
  if is_active() then return end
  local key = get_s("key")
  if key == nil or key == "" then
    S.last_error = "キーが未設定"
    return
  end
  if not ensure_objects() then return end
  apply_settings()
  S.last_error = ""
  if obs.obs_output_start(S.output) then
    S.want = true
    S.down_ticks = 0
    S.started_at = os.time()
    log("Twitchへの送信を開始しました")
  else
    local e = obs.obs_output_get_last_error(S.output)
    S.last_error = (e ~= nil and e ~= "") and e or "開始できませんでした"
    S.want = false
    log("開始失敗: " .. S.last_error)
  end
end

local function stop_twitch()
  S.want = false
  if is_active() then
    obs.obs_output_stop(S.output)
    log("Twitchへの送信を停止しました")
  end
end

-- ---------------------------------------------------------------------------
-- X(Twitter)
--   横の配信(OBS本体の配信出力)の映像・音声エンコーダをそのまま使う
-- ---------------------------------------------------------------------------
local function x_service_settings()
  local d = obs.obs_data_create()
  obs.obs_data_set_string(d, "server", get_s("x_server") or "")
  obs.obs_data_set_string(d, "key", get_s("x_key") or "")
  obs.obs_data_set_bool(d, "use_auth", false)
  return d
end

local function x_is_active()
  return X.output ~= nil and obs.obs_output_active(X.output)
end

local function x_is_reconnecting()
  if X.output == nil then return false end
  local ok, r = pcall(obs.obs_output_reconnecting, X.output)
  return ok and r == true
end

local function x_release_output()
  if X.output ~= nil then
    if obs.obs_output_active(X.output) then obs.obs_output_force_stop(X.output) end
    obs.obs_output_release(X.output)
    X.output = nil
  end
end

local function x_release_all()
  x_release_output()
  if X.service ~= nil then obs.obs_service_release(X.service); X.service = nil end
  if X.own_venc ~= nil then obs.obs_encoder_release(X.own_venc); X.own_venc = nil end
  if X.own_aenc ~= nil then obs.obs_encoder_release(X.own_aenc); X.own_aenc = nil end
end

-- 横の配信出力がまだ無い(OBS起動後に横を一度も始めていない)ときに使う、X専用のエンコーダ。
-- 横と同じ 10000kbps・Twitchと同じGPU。横と一緒に始めたときは使わない(横のものを借りる)
local function x_own_encoders()
  if X.own_venc == nil then
    local vs = video_settings()
    obs.obs_data_set_int(vs, "bitrate", 10000)
    for _, id in ipairs({ "obs_nvenc_h264_tex", "jim_nvenc", "ffmpeg_nvenc", "obs_x264" }) do -- NVIDIA以外のPCはCPU(x264)
      X.own_venc = obs.obs_video_encoder_create(id, "kiwi_x_video", vs, nil)
      if X.own_venc ~= nil then break end
    end
    obs.obs_data_release(vs)
    if X.own_venc == nil then return nil, nil end
    obs.obs_encoder_set_video(X.own_venc, obs.obs_get_video())
  end
  if X.own_aenc == nil then
    local as = obs.obs_data_create()
    obs.obs_data_set_int(as, "bitrate", 192)
    X.own_aenc = obs.obs_audio_encoder_create("ffmpeg_aac", "kiwi_x_audio", as, 0, nil)
    obs.obs_data_release(as)
    if X.own_aenc == nil then return nil, nil end
    obs.obs_encoder_set_audio(X.own_aenc, obs.obs_get_audio())
  end
  return X.own_venc, X.own_aenc
end

-- 横の配信出力からエンコーダを借りる。借りられなければ nil
local function main_encoders()
  local main = obs.obs_frontend_get_streaming_output()
  if main == nil then return nil, nil end
  local v = obs.obs_output_get_video_encoder(main)
  local a = obs.obs_output_get_audio_encoder(main, 0)
  obs.obs_output_release(main)
  return v, a
end

local function start_x()
  if x_is_active() then return end
  local server = get_s("x_server") or ""
  local key = get_s("x_key") or ""
  if server == "" then X.last_error = "URLが未設定"; return end
  if key == "" then X.last_error = "キーが未設定"; return end

  local venc, aenc = main_encoders()
  local shared = true
  if venc == nil or aenc == nil then
    -- 横をまだ一度も始めていない → X専用のエンコーダで送る
    venc, aenc = x_own_encoders()
    shared = false
    if venc == nil or aenc == nil then
      X.last_error = "エンコーダを作れません"
      log("X: " .. X.last_error)
      return
    end
  end

  local ss = x_service_settings()
  if X.service == nil then
    X.service = obs.obs_service_create("rtmp_custom", "kiwi_x_service", ss, nil)
  else
    obs.obs_service_update(X.service, ss)
  end
  obs.obs_data_release(ss)
  if X.service == nil then X.last_error = "出力を作れません"; return end

  -- 前回の出力が残っていれば捨てて作り直す(エンコーダが入れ替わっていても大丈夫なように)
  x_release_output()
  X.output = obs.obs_output_create("rtmp_output", "kiwi_x_output", nil, nil)
  if X.output == nil then X.last_error = "出力を作れません"; return end
  obs.obs_output_set_video_encoder(X.output, venc)
  obs.obs_output_set_audio_encoder(X.output, aenc, 0)
  obs.obs_output_set_service(X.output, X.service)
  obs.obs_output_set_reconnect_settings(X.output, 30, 5)

  X.last_error = ""
  if obs.obs_output_start(X.output) then
    X.want = true
    X.down_ticks = 0
    X.started_at = os.time()
    log("Xへの送信を開始しました (" .. (shared and "横のエンコーダを共有" or "X専用のエンコーダ") .. ")")
  else
    local e = obs.obs_output_get_last_error(X.output)
    X.last_error = (e ~= nil and e ~= "") and e or "開始できませんでした"
    X.want = false
    log("X: 開始失敗: " .. X.last_error)
    x_release_output()
  end
end

local function stop_x()
  X.want = false
  if x_is_active() then
    obs.obs_output_stop(X.output)
    log("Xへの送信を停止しました")
  end
end

-- 1秒ごと: 予期しない停止を見つける・止まった出力を片付ける
local CONNECT_GRACE = 20 -- 秒。RTMPSの接続には1秒以上かかることがある

local function x_tick()
  if X.want and not x_is_active() and not x_is_reconnecting() and os.time() - X.started_at >= CONNECT_GRACE then
    X.down_ticks = X.down_ticks + 1
    if X.down_ticks >= 2 then
      X.want = false
      local e = X.output and obs.obs_output_get_last_error(X.output) or nil
      X.last_error = (e ~= nil and e ~= "") and e or "切断されました"
      log("Xの送信が止まりました: " .. X.last_error)
    end
  else
    X.down_ticks = 0
  end
  if not X.want and X.output ~= nil and not x_is_active() and not x_is_reconnecting() then
    x_release_output()
  end
end

local function host_of(url)
  local h = (url or ""):match("^%a+://([^/]+)")
  return h or ""
end

local function release_all()
  x_release_all()
  if S.output ~= nil then
    if obs.obs_output_active(S.output) then obs.obs_output_force_stop(S.output) end
    obs.obs_output_release(S.output)
    S.output = nil
  end
  if S.service ~= nil then obs.obs_service_release(S.service); S.service = nil end
  if S.venc ~= nil then obs.obs_encoder_release(S.venc); S.venc = nil end
  if S.aenc ~= nil then obs.obs_encoder_release(S.aenc); S.aenc = nil end
end

-- ---------------------------------------------------------------------------
-- パネルとのやりとり(ファイル)
-- ---------------------------------------------------------------------------
local function cmd_path() return S.dir .. "twitch_cmd.json" end
local function status_path() return S.dir .. "twitch_status.json" end

local function read_commands(handle)
  local d = obs.obs_data_create_from_json_file(cmd_path())
  if d == nil then return end
  local arr = obs.obs_data_get_array(d, "cmds")
  if arr ~= nil then
    local n = obs.obs_data_array_count(arr)
    for i = 0, n - 1 do
      local item = obs.obs_data_array_item(arr, i)
      local id = obs.obs_data_get_int(item, "id")
      if id > S.last_cmd_id then
        S.last_cmd_id = id
        if handle then
          handle(obs.obs_data_get_string(item, "action"), obs.obs_data_get_string(item, "key"))
        end
      end
      obs.obs_data_release(item)
    end
    obs.obs_data_array_release(arr)
  end
  obs.obs_data_release(d)
end

local function handle_command(action, key)
  if action == "setKey" and key ~= nil and key ~= "" then
    obs.obs_data_set_string(S.settings, "key", key)
    apply_settings()
    obs.obs_frontend_save() -- スクリプトの設定(キー)を保存する
    log("Twitchのキーを更新しました")
  elseif action == "start" then
    start_twitch()
  elseif action == "stop" then
    stop_twitch()
  elseif action == "xSetKey" and key ~= nil and key ~= "" then
    obs.obs_data_set_string(S.settings, "x_key", key)
    obs.obs_frontend_save()
    log("Xのキーを更新しました")
  elseif action == "xSetServer" and key ~= nil and key ~= "" then
    obs.obs_data_set_string(S.settings, "x_server", key)
    obs.obs_frontend_save()
    log("XのURLを更新しました: " .. host_of(key))
  elseif action == "xStart" then
    start_x()
  elseif action == "xStop" then
    stop_x()
  end
end

local function write_status()
  local d = obs.obs_data_create()
  local key = get_s("key") or ""
  obs.obs_data_set_bool(d, "active", is_active())
  obs.obs_data_set_bool(d, "reconnecting", is_reconnecting())
  obs.obs_data_set_bool(d, "has_key", key ~= "")
  obs.obs_data_set_string(d, "key_tail", #key >= 4 and key:sub(-4) or "")
  obs.obs_data_set_string(d, "last_error", S.last_error)
  obs.obs_data_set_bool(d, "sync", get_b("sync"))
  obs.obs_data_set_int(d, "last_cmd_id", S.last_cmd_id)
  obs.obs_data_set_int(d, "bitrate", get_i("bitrate"))
  obs.obs_data_set_string(d, "encoder", S.encoder_id)
  -- X
  local xkey = get_s("x_key") or ""
  local xserver = get_s("x_server") or ""
  obs.obs_data_set_bool(d, "x_active", x_is_active())
  obs.obs_data_set_bool(d, "x_reconnecting", x_is_reconnecting())
  obs.obs_data_set_bool(d, "x_has_key", xkey ~= "")
  obs.obs_data_set_string(d, "x_key_tail", #xkey >= 4 and xkey:sub(-4) or "")
  obs.obs_data_set_bool(d, "x_has_server", xserver ~= "")
  obs.obs_data_set_string(d, "x_server_host", host_of(xserver))
  obs.obs_data_set_string(d, "x_last_error", X.last_error)
  obs.obs_data_set_bool(d, "x_sync", get_b("x_sync"))
  obs.obs_data_save_json(d, status_path())
  obs.obs_data_release(d)
end

local function tick()
  read_commands(handle_command)

  -- 予期しない停止(再接続もあきらめた)を見つける
  if S.want and not is_active() and not is_reconnecting() and os.time() - S.started_at >= CONNECT_GRACE then
    S.down_ticks = S.down_ticks + 1
    if S.down_ticks >= 2 then
      S.want = false
      local e = S.output and obs.obs_output_get_last_error(S.output) or nil
      S.last_error = (e ~= nil and e ~= "") and e or "切断されました"
      log("Twitchの送信が止まりました: " .. S.last_error)
    end
  else
    S.down_ticks = 0
  end

  x_tick()
  write_status()
end

-- ---------------------------------------------------------------------------
-- OBSのイベント
-- ---------------------------------------------------------------------------
local function on_event(event)
  if event == obs.OBS_FRONTEND_EVENT_STREAMING_STARTED then
    if get_b("sync") then start_twitch() end
    if get_b("x_sync") and (get_s("x_key") or "") ~= "" then start_x() end
  elseif event == obs.OBS_FRONTEND_EVENT_STREAMING_STOPPING then
    if get_b("sync") then stop_twitch() end
    if get_b("x_sync") then stop_x() end
  elseif event == obs.OBS_FRONTEND_EVENT_EXIT then
    stop_twitch()
    stop_x()
  end
end

local function launch_helper()
  local exe = S.dir .. "kiwi_hub_helper.exe"
  local f = io.open(exe, "rb")
  if f == nil then
    log("補助プログラムが見つかりません: " .. exe .. "（パスに日本語が入っていると開けません）")
    return
  end
  f:close()
  local win = exe:gsub("/", "\\")
  -- すでに動いていれば補助プログラム側がすぐ終了する
  os.execute('start "" "' .. win .. '"')
  log("補助プログラムを起動しました")
end

function script_load(s)
  S.settings = s
  S.dir = script_path()
  if S.dir:sub(-1) ~= "/" and S.dir:sub(-1) ~= "\\" then S.dir = S.dir .. "/" end
  -- 読み込む前に溜まっていた古い指示は実行しない
  read_commands(nil)
  obs.obs_frontend_add_event_callback(on_event)
  obs.timer_add(tick, 1000)
  if get_b("launch_helper") then launch_helper() end
  log("読み込みました: " .. S.dir)
end

function script_unload()
  obs.timer_remove(tick)
  release_all()
end
