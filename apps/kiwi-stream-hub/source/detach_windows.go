//go:build windows

package main

import (
	"os"
	"os/exec"
	"syscall"
)

const detachedEnv = "KIWI_HUB_DETACHED"

// OBSのLua(os.execute → cmd → start)から起動されると、OBSが開いているハンドルが
// まるごと引き継がれる。その中に obs-websocket の待ち受けソケット(4455)も入っていて、
// 補助プログラムが生きている間は OBS 終了時にソケットが閉じきれず、
// obs-websocket の終了処理([obs_module_unload] Shutting down...)で止まってしまう
// (補助プログラムは OBS が終わるのを待っているので、お互いに待ち続ける)。
//
// そこで、起動したらすぐ自分自身を「ハンドルを引き継がない」形で起動し直し、
// 引き継いだハンドルを持っている最初のプロセスは終了する。
// Goの os/exec は標準入出力以外のハンドルを子に渡さない。
// 戻り値 true のときは呼び出し側がすぐ終了する。
func detachIfNeeded() bool {
	if os.Getenv(detachedEnv) == "1" {
		return false
	}
	exe, err := os.Executable()
	if err != nil {
		return false
	}
	cmd := exec.Command(exe, os.Args[1:]...)
	cmd.Env = append(os.Environ(), detachedEnv+"=1")
	cmd.Stdin, cmd.Stdout, cmd.Stderr = nil, nil, nil // NUL につなぐ
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow: true,
		// DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
		CreationFlags: 0x00000008 | 0x00000200,
	}
	if err := cmd.Start(); err != nil {
		return false // 起動し直せなければ、そのまま今のプロセスで動く
	}
	_ = cmd.Process.Release()
	return true
}
