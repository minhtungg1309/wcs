package grpcadapter

import (
	"google.golang.org/grpc"
	pb "wcs_contracts/device/v1"
)

// NewServer creates a gRPC server and registers the DeviceGateway service handler.
func NewServer(service pb.DeviceGatewayServer) *grpc.Server {
	srv := grpc.NewServer()
	pb.RegisterDeviceGatewayServer(srv, service)
	return srv
}
