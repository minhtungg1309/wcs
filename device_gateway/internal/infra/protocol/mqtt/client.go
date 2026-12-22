package mqtt

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"sync"
	"time"
)

// MessageHandler handles an incoming MQTT PUBLISH payload for a topic.
type MessageHandler func(topic string, payload []byte)

// Client is a lightweight, zero-dependency MQTT 3.1.1 client over TCP.
type Client struct {
	addr     string
	clientID string
	username string
	password string

	mu       sync.Mutex
	conn     net.Conn
	writeMu  sync.Mutex
	packetID uint16
	subs     map[string]MessageHandler
	closed   bool
	stopCh   chan struct{}
}

func NewClient(addr, clientID, username, password string) *Client {
	return &Client{
		addr:     addr,
		clientID: clientID,
		username: username,
		password: password,
		subs:     make(map[string]MessageHandler),
		stopCh:   make(chan struct{}),
	}
}

func (c *Client) Connect(ctx context.Context) error {
	c.mu.Lock()
	if c.conn != nil {
		c.mu.Unlock()
		return nil
	}
	c.mu.Unlock()

	dialer := &net.Dialer{Timeout: 5 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp", c.addr)
	if err != nil {
		return fmt.Errorf("mqtt dial %s: %w", c.addr, err)
	}

	if err := c.sendConnect(conn); err != nil {
		_ = conn.Close()
		return err
	}
	if err := readConnAck(conn); err != nil {
		_ = conn.Close()
		return err
	}

	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		_ = conn.Close()
		return errors.New("mqtt client closed")
	}
	c.conn = conn
	subsCopy := make(map[string]MessageHandler, len(c.subs))
	for t, h := range c.subs {
		subsCopy[t] = h
	}
	c.mu.Unlock()

	for topic := range subsCopy {
		_ = c.sendSubscribe(topic)
	}

	go c.readLoop(conn)
	go c.pingLoop(conn)
	return nil
}

func (c *Client) Subscribe(topic string, handler MessageHandler) error {
	c.mu.Lock()
	c.subs[topic] = handler
	connected := c.conn != nil
	c.mu.Unlock()
	if connected {
		return c.sendSubscribe(topic)
	}
	return nil
}

func (c *Client) Publish(topic string, payload []byte) error {
	c.mu.Lock()
	conn := c.conn
	c.mu.Unlock()
	if conn == nil {
		return errors.New("mqtt not connected")
	}

	var body bytes.Buffer
	writeMQTTString(&body, topic)
	body.Write(payload)

	frame := encodePacket(0x30, body.Bytes()) // PUBLISH QoS 0
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	_, err := conn.Write(frame)
	return err
}

func (c *Client) Close() error {
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return nil
	}
	c.closed = true
	close(c.stopCh)
	conn := c.conn
	c.conn = nil
	c.mu.Unlock()
	if conn != nil {
		_, _ = conn.Write([]byte{0xE0, 0x00}) // DISCONNECT
		return conn.Close()
	}
	return nil
}

func (c *Client) sendConnect(conn net.Conn) error {
	var body bytes.Buffer
	writeMQTTString(&body, "MQTT")
	body.WriteByte(0x04) // Protocol Level 4 (MQTT 3.1.1)
	var flags byte = 0x02 // Clean Session
	if c.username != "" {
		flags |= 0x80
	}
	if c.password != "" {
		flags |= 0x40
	}
	body.WriteByte(flags)
	_ = binary.Write(&body, binary.BigEndian, uint16(30)) // KeepAlive 30s
	writeMQTTString(&body, c.clientID)
	if c.username != "" {
		writeMQTTString(&body, c.username)
	}
	if c.password != "" {
		writeMQTTString(&body, c.password)
	}

	frame := encodePacket(0x10, body.Bytes())
	_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	_, err := conn.Write(frame)
	return err
}

func readConnAck(conn net.Conn) error {
	_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	defer conn.SetReadDeadline(time.Time{})
	buf := make([]byte, 4)
	if _, err := io.ReadFull(conn, buf); err != nil {
		return fmt.Errorf("mqtt read connack: %w", err)
	}
	if buf[0] != 0x20 || buf[1] != 0x02 {
		return fmt.Errorf("mqtt invalid connack header: %x", buf)
	}
	if buf[3] != 0x00 {
		return fmt.Errorf("mqtt connack refused code=%d", buf[3])
	}
	return nil
}

func (c *Client) sendSubscribe(topic string) error {
	c.mu.Lock()
	conn := c.conn
	c.packetID++
	if c.packetID == 0 {
		c.packetID = 1
	}
	pid := c.packetID
	c.mu.Unlock()
	if conn == nil {
		return errors.New("mqtt not connected")
	}

	var body bytes.Buffer
	_ = binary.Write(&body, binary.BigEndian, pid)
	writeMQTTString(&body, topic)
	body.WriteByte(0x00) // Requested QoS 0

	frame := encodePacket(0x82, body.Bytes()) // SUBSCRIBE
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	_, err := conn.Write(frame)
	return err
}

func (c *Client) pingLoop(conn net.Conn) {
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-c.stopCh:
			return
		case <-ticker.C:
			c.mu.Lock()
			same := c.conn == conn
			c.mu.Unlock()
			if !same {
				return
			}
			c.writeMu.Lock()
			_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
			_, err := conn.Write([]byte{0xC0, 0x00}) // PINGREQ
			c.writeMu.Unlock()
			if err != nil {
				_ = conn.Close()
				return
			}
		}
	}
}

func (c *Client) readLoop(conn net.Conn) {
	defer func() {
		_ = conn.Close()
		c.mu.Lock()
		if c.conn == conn {
			c.conn = nil
		}
		c.mu.Unlock()
	}()

	reader := bufio.NewReader(conn)
	for {
		header, err := reader.ReadByte()
		if err != nil {
			return
		}
		remLen, err := readRemainingLength(reader)
		if err != nil {
			return
		}
		payload := make([]byte, remLen)
		if remLen > 0 {
			if _, err := io.ReadFull(reader, payload); err != nil {
				return
			}
		}

		pktType := header >> 4
		if pktType == 3 { // PUBLISH
			qos := (header >> 1) & 0x03
			topic, rest, ok := readMQTTString(payload)
			if !ok {
				continue
			}
			if qos > 0 {
				if len(rest) < 2 {
					continue
				}
				pid := binary.BigEndian.Uint16(rest[:2])
				rest = rest[2:]
				if qos == 1 {
					// Send PUBACK so QoS 1 publishers don't stall
					ack := []byte{0x40, 0x02, byte(pid >> 8), byte(pid)}
					c.writeMu.Lock()
					_, _ = conn.Write(ack)
					c.writeMu.Unlock()
				}
			}
			c.dispatch(topic, rest)
		}
	}
}

func (c *Client) dispatch(topic string, payload []byte) {
	c.mu.Lock()
	handler := c.subs[topic]
	c.mu.Unlock()
	if handler != nil {
		cp := make([]byte, len(payload))
		copy(cp, payload)
		handler(topic, cp)
	}
}

func writeMQTTString(b *bytes.Buffer, s string) {
	_ = binary.Write(b, binary.BigEndian, uint16(len(s)))
	b.WriteString(s)
}

func readMQTTString(data []byte) (string, []byte, bool) {
	if len(data) < 2 {
		return "", nil, false
	}
	n := int(binary.BigEndian.Uint16(data[:2]))
	if len(data) < 2+n {
		return "", nil, false
	}
	return string(data[2 : 2+n]), data[2+n:], true
}

func encodePacket(header byte, body []byte) []byte {
	var out bytes.Buffer
	out.WriteByte(header)
	x := len(body)
	for {
		encoded := byte(x % 128)
		x /= 128
		if x > 0 {
			encoded |= 0x80
		}
		out.WriteByte(encoded)
		if x == 0 {
			break
		}
	}
	out.Write(body)
	return out.Bytes()
}

func readRemainingLength(r *bufio.Reader) (int, error) {
	multiplier := 1
	value := 0
	for i := 0; i < 4; i++ {
		b, err := r.ReadByte()
		if err != nil {
			return 0, err
		}
		value += int(b&127) * multiplier
		if (b & 128) == 0 {
			return value, nil
		}
		multiplier *= 128
	}
	return 0, errors.New("malformed mqtt remaining length")
}
