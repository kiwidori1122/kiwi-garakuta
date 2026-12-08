//go:build windows

package main

import (
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// obs64.exe が動いているか(プロセス一覧を直接見る。コマンドは起動しない)
func obsRunning() bool {
	snap, err := syscall.CreateToolhelp32Snapshot(syscall.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return true // 分からないときは動いている扱い
	}
	defer syscall.CloseHandle(snap)
	var pe syscall.ProcessEntry32
	pe.Size = uint32(unsafe.Sizeof(pe))
	if err := syscall.Process32First(snap, &pe); err != nil {
		return true
	}
	for {
		name := strings.ToLower(syscall.UTF16ToString(pe.ExeFile[:]))
		if name == "obs64.exe" || name == "obs.exe" {
			return true
		}
		if err := syscall.Process32Next(snap, &pe); err != nil {
			return false
		}
	}
}

func watchOBS(onGone func()) {
	// 起動直後はOBSより先に立ち上がることもあるので少し待つ
	time.Sleep(60 * time.Second)
	miss := 0
	for {
		time.Sleep(10 * time.Second)
		if obsRunning() {
			miss = 0
			continue
		}
		miss++
		if miss >= 3 {
			onGone()
			return
		}
	}
}
