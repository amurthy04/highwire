package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"highwire.local/mac/internal/app"
)

func open(url string, noBrowser bool) error {
	fmt.Println("Highwire is running at " + url)
	if noBrowser {
		return nil
	}
	if runtime.GOOS != "darwin" {
		return errors.New("use -no-open when testing outside macOS")
	}
	// The previous release used Chrome when present, then Safari. Reusing the
	// same browser and origin keeps the user's local saves visible.
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if _, err := os.Stat("/Applications/Google Chrome.app"); err == nil {
		if err = exec.CommandContext(ctx, "/usr/bin/open", "-b", "com.google.Chrome", url).Run(); err == nil {
			return nil
		}
	}
	if err := exec.CommandContext(ctx, "/usr/bin/open", "-b", "com.apple.Safari", url).Run(); err == nil {
		return nil
	}
	return exec.CommandContext(ctx, "/usr/bin/open", url).Run()
}
func alert(summary string, noBrowser bool) {
	fmt.Fprintln(os.Stderr, summary)
	if noBrowser || runtime.GOOS != "darwin" {
		return
	}
	const script = `on run input
display alert "Highwire" message (item 1 of input) buttons {"OK"} default button 1 as warning
end run`
	_ = exec.Command("/usr/bin/osascript", "-e", script, summary).Run()
}

func bindError(addr string, err error) string {
	if errors.Is(err, syscall.EADDRINUSE) {
		return "Highwire uses " + addr + " to keep your saves in the same browser profile. Close any other Highwire tabs or stop the older Terminal launcher, then wait five seconds and reopen this copy. If another app uses that address, close it first."
	}
	return "Highwire could not start its local server at " + addr + ".\n\n" + err.Error()
}

func main() {
	// Finder can append a process serial number on launch.
	if len(os.Args) > 1 && strings.HasPrefix(os.Args[1], "-psn_") {
		os.Args = os.Args[:1]
	}
	root := flag.String("root", "", "Resource directory for a test launch")
	noBrowser := flag.Bool("no-open", false, "Print local URL without launching a browser")
	ephemeral := flag.Bool("test-port", false, "Use an isolated port for headless tests")
	flag.Parse()
	if *ephemeral && !*noBrowser {
		alert("A test port requires -no-open.", true)
		os.Exit(2)
	}
	if *root == "" {
		exe, err := os.Executable()
		if err != nil {
			alert("Highwire could not find the app folder.", *noBrowser)
			os.Exit(1)
		}
		*root = filepath.Join(filepath.Dir(exe), "..", "Resources")
	}
	addr := app.DefaultAddress
	if *ephemeral {
		addr = "127.0.0.1:0"
	}
	l, err := net.Listen("tcp4", addr)
	if err != nil {
		alert(bindError(addr, err), *noBrowser)
		os.Exit(1)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	err = app.Run(ctx, l, *root, func(url string) error { return open(url, *noBrowser) })
	if err != nil {
		alert("Highwire could not launch the game. Extract the complete download and check that a default browser is available.\n\n"+err.Error(), *noBrowser)
		os.Exit(1)
	}
}
