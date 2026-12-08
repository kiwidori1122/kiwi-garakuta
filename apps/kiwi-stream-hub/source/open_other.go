//go:build !windows

package main

import (
	"fmt"
	"os"
)

// Windows以外では開けない。テスト用に KIWI_HUB_TEST_OPENLOG があれば、開くはずのURLをそのファイルに書く
func openBrowser(u string) error {
	if p := os.Getenv("KIWI_HUB_TEST_OPENLOG"); p != "" {
		return os.WriteFile(p, []byte(u), 0o600)
	}
	return fmt.Errorf("この環境ではブラウザを開けません: %s", u)
}
