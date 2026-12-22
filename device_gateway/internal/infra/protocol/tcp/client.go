package tcp

import (
	"context"
	"net"
	"sync"
	"time"
)

// Client owns a serialized TCP connection and enforces request deadlines.
// The device driver supplies its own framing and response correlation.
type Client struct {
	address string
	mu      sync.Mutex
	conn    net.Conn
}

func New(address string) *Client { return &Client{address: address} }

func (c *Client) Exchange(ctx context.Context, exchange func(net.Conn) error) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return err
	}
	var err error
	if c.conn == nil {
		c.conn, err = (&net.Dialer{KeepAlive: 30 * time.Second}).DialContext(ctx, "tcp", c.address)
		if err != nil {
			return err
		}
	}
	conn := c.conn
	deadline, _ := ctx.Deadline()
	if err = conn.SetDeadline(deadline); err != nil {
		c.invalidate()
		return err
	}
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer func() {
		if !stop() {
			c.invalidate()
		}
	}()
	if err = exchange(conn); err != nil {
		c.invalidate()
		return err
	}
	return nil
}
func (c *Client) invalidate() {
	if c.conn != nil {
		_ = c.conn.Close()
		c.conn = nil
	}
}
