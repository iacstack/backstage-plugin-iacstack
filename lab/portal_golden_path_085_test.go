package controller

import (
	"os"
	"strings"
	"testing"

	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/types"
	"sigs.k8s.io/yaml"
)

func TestPortalGoldenPath085(t *testing.T) {
	all := []unstructured.Unstructured{}
	for _, name := range []string{"web-vpc", "web-ec2", "web-nginx"} {
		content, err := os.ReadFile(os.Getenv("PORTAL_MANIFESTS") + "/" + name + ".yaml")
		if err != nil {
			t.Fatal(err)
		}
		raw, err := yaml.YAMLToJSON(content)
		if err != nil {
			t.Fatal(err)
		}
		o := unstructured.Unstructured{}
		if err = o.UnmarshalJSON(raw); err != nil {
			t.Fatal(err)
		}
		o.SetUID(types.UID("uid-" + name))
		o.SetGeneration(1)
		if _, err = Intent(&o); err != nil {
			t.Fatal(name, err)
		}
		all = append(all, o)
	}
	publish := func(i int, outputs M) {
		o := &all[i]
		o.Object["status"] = M{"observedGeneration": int64(1), "conditions": []any{M{"type": "Ready", "status": "True", "observedGeneration": int64(1)}}, "outputs": outputs, "outputPublication": M{
			"state": "Fresh", "uid": string(o.GetUID()), "generation": int64(1), "revision": "", "sha256": intentDigest(outputs), "sequence": int64(1), "workflowUID": "workflow-1", "intentHash": strings.Repeat("a", 64)}}
	}
	resolve := func(index int) (M, error) {
		o := &all[index]
		d, err := Intent(o)
		if err != nil {
			t.Fatal(err)
		}
		s, err := specOf(o)
		if err != nil {
			t.Fatal(err)
		}
		return materializeInputIntent(o, s, d, all)
	}
	if _, err := resolve(1); err == nil {
		t.Fatal("released EC2 with no VPC publication")
	}
	publish(0, M{"vpc_id": "vpc-test", "subnet_id": "subnet-test", "security_group_ids": []any{"sg-a", "sg-b"}})
	ec2, err := resolve(1)
	if err != nil {
		t.Fatal(err)
	}
	inp := obj(ec2["inputs"])
	if inp["vpc_id"] != "vpc-test" || inp["subnet_id"] != "subnet-test" || len(arr(inp["security_group_ids"])) != 2 || inp["instance_type"] != "t3.micro" || len(obj(ec2["inputRefProvenance"])) != 3 {
		t.Fatal("bad EC2 effective intent")
	}
	if _, err := resolve(2); err == nil {
		t.Fatal("released Ansible before EC2")
	}
	publish(1, M{"instance_id": "i-test", "private_ip": "10.42.0.7"})
	if _, err := resolve(2); err == nil {
		t.Fatal("released a partial EC2 publication")
	}
	publish(1, M{"instance_id": "i-test", "private_ip": "10.42.0.7", "host_vars": M{"enabled": false, "count": int64(2)}})
	nginx, err := resolve(2)
	if err != nil {
		t.Fatal(err)
	}
	vars := obj(nginx["inputs"])
	if vars["host"] != "10.42.0.7" || vars["listen_port"] != int64(80) || obj(vars["host_vars"])["enabled"] != false || len(obj(nginx["inputRefProvenance"])) != 2 {
		t.Fatal("bad Ansible effective intent")
	}
	obj(obj(all[1].Object["status"])["outputPublication"])["state"] = "Stale"
	if _, err := resolve(2); err == nil {
		t.Fatal("released stale EC2 output")
	}
	// Call the controller's Intent entry point once per destroy, in reverse order.
	for _, i := range []int{2, 1, 0} {
		obj(all[i].Object["spec"])["lifecycle"] = M{"destroy": true}
		if i > 0 {
			all[i].Object["status"] = M{"lastEffectiveIntent": []M{nil, ec2, nginx}[i]}
		}
		restored, err := Intent(&all[i])
		if err != nil || restored["operation"] != "destroy" {
			t.Fatal("destroy", i, err)
		}
		if i == 2 && obj(restored["inputs"])["host"] != "10.42.0.7" {
			t.Fatal("destroy lost host")
		}
		if i == 1 && obj(restored["inputs"])["subnet_id"] != "subnet-test" {
			t.Fatal("destroy lost subnet")
		}
	}
	t.Log("3 rendered objects accepted; typed values, provenance, missing/stale blocking and destroy snapshot passed")
}
