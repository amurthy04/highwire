package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"

	"highwire.local/mac/internal/packageapp"
)

func main() {
	repo := flag.String("repo", "", "Game project root with public, server.mjs and built dist")
	launcher := flag.String("launcher", "", "Path to Darwin arm64 Highwire executable")
	license := flag.String("license", "", "Path to the Go toolchain license")
	output := flag.String("output", "", "Write the ZIP and its SHA-256 checksum to disk")
	serve := flag.Bool("serve", false, "Keep the ZIP in memory and serve it on a temporary loopback port")
	flag.Parse()
	log.SetFlags(0)
	if *serve && *output != "" {
		log.Fatal("choose only one of -serve and -output")
	}
	plan, err := packageapp.Prepare(*repo, *launcher, *license)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("Apple Silicon bundle preflight passed for %d files (%.1f MiB before compression).\n", plan.Count(), float64(plan.Size)/(1<<20))
	if *serve {
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer stop()
		err = plan.Serve(ctx, func(url, digest string, size int) {
			fmt.Printf("ZIP (%d bytes): %s\nChecksum: %s.sha256\nSHA-256: %s\nPress Control-C to stop.\n", size, url, url, digest)
		})
		if err != nil && !errors.Is(err, context.Canceled) {
			log.Fatal(err)
		}
		return
	}
	if *output != "" {
		hash, err := plan.Save(*output)
		if err != nil {
			log.Fatal(err)
		}
		fmt.Printf("%s  %s\n", hash, *output)
	}
}
