//go:build ignore

// Isolated API for the readback experiment. Never load an existing cluster.
package main

import (
	"os"
	"os/signal"
	"syscall"

	"sigs.k8s.io/controller-runtime/pkg/envtest"
)

func main() {
	local := false
	test := &envtest.Environment{
		UseExistingCluster: &local, CRDDirectoryPaths: []string{"config/crd"},
		ErrorIfCRDPathMissing: true,
	}
	test.ControlPlane.GetAPIServer().Configure().Set("advertise-address", "127.0.0.1")
	done := make(chan os.Signal, 1)
	signal.Notify(done, os.Interrupt, syscall.SIGTERM)
	if _, err := test.Start(); err != nil {
		panic(err)
	}
	defer test.Stop()
	if err := os.WriteFile("/tmp/ordinary.conf", test.KubeConfig, 0600); err != nil {
		panic(err)
	}
	<-done
}
