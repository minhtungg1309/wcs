package main

import (
	"device_simulator/seer"
	"flag"
	"log"
	"net"
)

func main() {
	status := flag.String("status", "127.0.0.1:19204", "SEER status listen address")
	nav := flag.String("navigation", "127.0.0.1:19206", "SEER navigation listen address")
	flag.Parse()
	statusListener, err := net.Listen("tcp", *status)
	if err != nil {
		log.Fatal(err)
	}
	defer statusListener.Close()
	navListener, err := net.Listen("tcp", *nav)
	if err != nil {
		log.Fatal(err)
	}
	defer navListener.Close()
	robot := seer.New()
	log.Printf("SEER simulator: status %s navigation %s", *status, *nav)
	go robot.Serve(statusListener)
	robot.Serve(navListener)
}
