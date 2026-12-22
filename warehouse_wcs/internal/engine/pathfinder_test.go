package engine

import (
	"testing"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/mapspace"
)

func TestFindPathAStar_RoutesAroundBlockedNode(t *testing.T) {
	// Grid:
	// N1(0,0) -> N2(1200,0) -> N3(2400,0)
	//   |                        ^
	// N4(0,1200) -> N5(1200,1200) -> N6(2400,1200)
	n1 := domain.Node{ID: uuid.New(), Code: "N1", X: 0, Y: 0, IsEnabled: true}
	n2 := domain.Node{ID: uuid.New(), Code: "N2", X: 1200, Y: 0, IsEnabled: true}
	n3 := domain.Node{ID: uuid.New(), Code: "N3", X: 2400, Y: 0, IsEnabled: true}
	n4 := domain.Node{ID: uuid.New(), Code: "N4", X: 0, Y: 1200, IsEnabled: true}
	n5 := domain.Node{ID: uuid.New(), Code: "N5", X: 1200, Y: 1200, IsEnabled: true}
	n6 := domain.Node{ID: uuid.New(), Code: "N6", X: 2400, Y: 1200, IsEnabled: true}

	edges := []domain.Edge{
		{ID: uuid.New(), FromNodeID: n1.ID, ToNodeID: n2.ID, DistanceMM: 1200, CostWeight: 100, IsEnabled: true},
		{ID: uuid.New(), FromNodeID: n2.ID, ToNodeID: n3.ID, DistanceMM: 1200, CostWeight: 100, IsEnabled: true},
		{ID: uuid.New(), FromNodeID: n1.ID, ToNodeID: n4.ID, DistanceMM: 1200, CostWeight: 100, IsEnabled: true},
		{ID: uuid.New(), FromNodeID: n4.ID, ToNodeID: n5.ID, DistanceMM: 1200, CostWeight: 100, IsEnabled: true},
		{ID: uuid.New(), FromNodeID: n5.ID, ToNodeID: n6.ID, DistanceMM: 1200, CostWeight: 100, IsEnabled: true},
		{ID: uuid.New(), FromNodeID: n6.ID, ToNodeID: n3.ID, DistanceMM: 1200, CostWeight: 100, IsEnabled: true},
	}

	cm := BuildCachedMap(mapspace.MapSnapshot{
		Nodes: []domain.Node{n1, n2, n3, n4, n5, n6},
		Edges: edges,
	})

	// Shortest path unobstructed: N1 -> N2 -> N3
	res, err := FindPathAStar(cm, n1.ID, n3.ID, 500, nil)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(res.Nodes) != 3 || res.Nodes[1].Code != "N2" {
		t.Fatalf("expected N1->N2->N3, got %+v", res.Nodes)
	}

	// Block N2 -> A* must detour via N1 -> N4 -> N5 -> N6 -> N3
	resDetour, err := FindPathAStar(cm, n1.ID, n3.ID, 500, map[uuid.UUID]bool{n2.ID: true})
	if err != nil {
		t.Fatalf("unexpected detour error: %v", err)
	}
	if len(resDetour.Nodes) != 5 || resDetour.Nodes[1].Code != "N4" || resDetour.Nodes[4].Code != "N3" {
		t.Fatalf("expected detour N1->N4->N5->N6->N3, got %+v", resDetour.Nodes)
	}
}
