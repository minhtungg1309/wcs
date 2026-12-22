package seer

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"

	"device_gateway/internal/infra/protocol/tcp"
)

// wireClient implements SEER's 16-byte binary header and JSON payload.
type wireClient struct {
	transport *tcp.Client
	sequence  uint16
}

func newWireClient(address string) *wireClient { return &wireClient{transport: tcp.New(address)} }

func (c *wireClient) Exchange(ctx context.Context, requestID, responseID uint16, payload, result any) error {
	var body []byte
	var err error
	if payload != nil {
		body, err = json.Marshal(payload)
		if err != nil {
			return err
		}
	}
	return c.transport.Exchange(ctx, func(conn net.Conn) error {
		c.sequence++
		if c.sequence == 0 {
			c.sequence = 1
		}
		header := make([]byte, 16)
		header[0], header[1] = 0x5a, 1
		binary.BigEndian.PutUint16(header[2:4], c.sequence)
		binary.BigEndian.PutUint32(header[4:8], uint32(len(body)))
		binary.BigEndian.PutUint16(header[8:10], requestID)
		frame := append(header, body...)
		n, err := conn.Write(frame)
		if err != nil {
			return err
		}
		if n != len(frame) {
			return io.ErrShortWrite
		}
		for {
			if _, err = io.ReadFull(conn, header); err != nil {
				return err
			}
			if header[0] != 0x5a || header[1] != 1 {
				return fmt.Errorf("invalid SEER response frame")
			}
			size := binary.BigEndian.Uint32(header[4:8])
			if size > 4*1024*1024 {
				return fmt.Errorf("invalid SEER response size %d", size)
			}
			raw := make([]byte, size)
			if _, err = io.ReadFull(conn, raw); err != nil {
				return err
			}
			if binary.BigEndian.Uint16(header[2:4]) != c.sequence || binary.BigEndian.Uint16(header[8:10]) != responseID {
				continue
			}
			return json.Unmarshal(raw, result)
		}
	})
}
