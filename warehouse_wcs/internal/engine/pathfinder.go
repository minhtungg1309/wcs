package engine

import (
	"container/heap"
	"fmt"
	"math"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
)

type PathNode struct {
	NodeID uuid.UUID `json:"node_id"`
	Code   string    `json:"code"`
	X      int       `json:"x"`
	Y      int       `json:"y"`
	Z      int       `json:"z"`
}

type RouteResult struct {
	Nodes           []PathNode `json:"nodes"`
	TotalDistanceMM int        `json:"total_distance_mm"`
	TotalCost       float64    `json:"total_cost"`
}

type astarItem struct {
	nodeID uuid.UUID
	gScore float64
	fScore float64
	index  int
}

type astarPQ []*astarItem

func (pq astarPQ) Len() int           { return len(pq) }
func (pq astarPQ) Less(i, j int) bool { return pq[i].fScore < pq[j].fScore }
func (pq astarPQ) Swap(i, j int) {
	pq[i], pq[j] = pq[j], pq[i]
	pq[i].index = i
	pq[j].index = j
}
func (pq *astarPQ) Push(x any) {
	item := x.(*astarItem)
	item.index = len(*pq)
	*pq = append(*pq, item)
}
func (pq *astarPQ) Pop() any {
	old := *pq
	n := len(old)
	item := old[n-1]
	old[n-1] = nil
	*pq = old[:n-1]
	return item
}

func heuristic(a, b domain.Node) float64 {
	dx := float64(a.X - b.X)
	dy := float64(a.Y - b.Y)
	return math.Hypot(dx, dy)
}

// FindPathAStar computes the shortest valid path on a CachedMap's directed graph
// respecting enabled nodes/edges, weight limits, and optional blocked nodes (traffic locks).
func FindPathAStar(
	cm *CachedMap,
	startNodeID, goalNodeID uuid.UUID,
	loadWeightKG float64,
	blockedNodes map[uuid.UUID]bool,
) (RouteResult, error) {
	start, ok1 := cm.NodeByID[startNodeID]
	goal, ok2 := cm.NodeByID[goalNodeID]
	if !ok1 || !ok2 {
		return RouteResult{}, fmt.Errorf("%w: start or goal node not found in map cache", domain.ErrNotFound)
	}
	if startNodeID == goalNodeID {
		return RouteResult{
			Nodes: []PathNode{{NodeID: start.ID, Code: start.Code, X: start.X, Y: start.Y, Z: start.Z}},
		}, nil
	}

	gScore := map[uuid.UUID]float64{startNodeID: 0}
	distScore := map[uuid.UUID]int{startNodeID: 0}
	cameFrom := make(map[uuid.UUID]uuid.UUID)
	closed := make(map[uuid.UUID]bool)

	pq := &astarPQ{}
	heap.Init(pq)
	heap.Push(pq, &astarItem{
		nodeID: startNodeID,
		gScore: 0,
		fScore: heuristic(start, goal),
	})

	for pq.Len() > 0 {
		cur := heap.Pop(pq).(*astarItem)
		if cur.nodeID == goalNodeID {
			return reconstructPath(cm, cameFrom, goalNodeID, distScore[goalNodeID], gScore[goalNodeID]), nil
		}
		if closed[cur.nodeID] {
			continue
		}
		closed[cur.nodeID] = true

		for _, edge := range cm.OutEdges[cur.nodeID] {
			if !edge.IsEnabled {
				continue
			}
			if edge.LimitWeightKG != nil && loadWeightKG > *edge.LimitWeightKG {
				continue
			}
			nextID := edge.ToNodeID
			if closed[nextID] {
				continue
			}
			if nextID != goalNodeID && blockedNodes != nil && blockedNodes[nextID] {
				continue
			}
			nextNode, ok := cm.NodeByID[nextID]
			if !ok || !nextNode.IsEnabled {
				continue
			}

			stepCost := float64(edge.DistanceMM)
			if stepCost <= 0 {
				stepCost = 1000
			}
			if edge.CostWeight > 0 {
				stepCost = stepCost * (float64(edge.CostWeight) / 100.0)
			}
			tentativeG := cur.gScore + stepCost
			if oldG, seen := gScore[nextID]; !seen || tentativeG < oldG {
				cameFrom[nextID] = cur.nodeID
				gScore[nextID] = tentativeG
				distScore[nextID] = distScore[cur.nodeID] + edge.DistanceMM
				heap.Push(pq, &astarItem{
					nodeID: nextID,
					gScore: tentativeG,
					fScore: tentativeG + heuristic(nextNode, goal),
				})
			}
		}
	}

	return RouteResult{}, fmt.Errorf("%w: no valid A* path from %s to %s", domain.ErrConflict, start.Code, goal.Code)
}

func reconstructPath(cm *CachedMap, cameFrom map[uuid.UUID]uuid.UUID, goalID uuid.UUID, totalDist int, totalCost float64) RouteResult {
	var rev []PathNode
	cur := goalID
	for {
		n := cm.NodeByID[cur]
		rev = append(rev, PathNode{NodeID: n.ID, Code: n.Code, X: n.X, Y: n.Y, Z: n.Z})
		prev, ok := cameFrom[cur]
		if !ok {
			break
		}
		cur = prev
	}
	for i, j := 0, len(rev)-1; i < j; i, j = i+1, j-1 {
		rev[i], rev[j] = rev[j], rev[i]
	}
	return RouteResult{
		Nodes:           rev,
		TotalDistanceMM: totalDist,
		TotalCost:       totalCost,
	}
}
