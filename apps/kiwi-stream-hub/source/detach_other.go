//go:build !windows

package main

func detachIfNeeded() bool { return false }
