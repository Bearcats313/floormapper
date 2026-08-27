// Dependency graph and topological sort over stations and walls.
// See docs/floorplan-builder-trd.md §5.1.
//
// Stations depend on wall offsets (a `twoWalls` fix reads two already-fixed
// wall offsets); wall offsets depend on station positions (every shot that
// targets a wall was taken from some station). The graph has a node per
// station and per wall; if it contains a cycle, solving stops entirely
// rather than producing partial geometry.

import type { Floor, Id, Observation } from '../model';

export type NodeId = string;

export function stationNode(id: Id): NodeId {
  return `station:${id}`;
}

export function wallNode(id: Id): NodeId {
  return `wall:${id}`;
}

export function parseNode(node: NodeId): { type: 'station' | 'wall'; id: Id } {
  const i = node.indexOf(':');
  const type = node.slice(0, i) as 'station' | 'wall';
  return { type, id: node.slice(i + 1) };
}

export interface DependencyGraph {
  nodes: Set<NodeId>;
  /** node -> set of nodes that must be resolved before it. */
  deps: Map<NodeId, Set<NodeId>>;
}

function addNode(g: DependencyGraph, n: NodeId) {
  if (!g.nodes.has(n)) {
    g.nodes.add(n);
    g.deps.set(n, new Set());
  }
}

function addDep(g: DependencyGraph, n: NodeId, dependsOn: NodeId) {
  addNode(g, n);
  addNode(g, dependsOn);
  g.deps.get(n)!.add(dependsOn);
}

function wallIdsTargetedBy(obs: Observation): Id[] {
  switch (obs.kind) {
    case 'perp':
      return obs.targetWallId ? [obs.targetWallId] : [];
    case 'along':
      return [obs.wallId];
    case 'freeWall':
      return [obs.wallId];
    case 'span':
    case 'curve':
      return [];
  }
}

/**
 * Observation ids that a station uses to fix *its own* position (i.e. the
 * observation was taken from that same station). These are excluded from
 * the wall's "depends on the stations that shot it" edges below — otherwise
 * every ordinary `twoWalls` station would form a 2-node cycle with the wall
 * it just used to fix itself (station -> wall via the fix, wall -> station
 * via that same shot targeting it), even though the TRD is explicit that
 * normal capture never produces a cycle (§5.1). A fixing shot still
 * establishes the station's position from the wall's already-resolved
 * offset; it just isn't also treated as an independent redundancy estimate
 * for that wall (see solve/index.ts, which applies the same exclusion).
 *
 * If a station's fix instead references an observation taken from a
 * *different* station (only possible by editing a shot's target into an
 * inconsistent state), that edge is real and left in place — which is
 * exactly the case the TRD calls out as the one way a cycle can occur.
 */
export function selfFixingObservationIds(floor: Floor): Set<Id> {
  const ids = new Set<Id>();
  for (const station of floor.stations) {
    const fix = station.fix;
    if (fix.kind !== 'twoWalls') continue;
    for (const obsId of [fix.obsXId, fix.obsYId]) {
      const obs = floor.observations.find((o) => o.id === obsId);
      if (obs && 'stationId' in obs && obs.stationId === station.id) {
        ids.add(obsId);
      }
    }
  }
  return ids;
}

export function buildDependencyGraph(floor: Floor): DependencyGraph {
  const g: DependencyGraph = { nodes: new Set(), deps: new Map() };
  const selfFixing = selfFixingObservationIds(floor);

  for (const station of floor.stations) {
    addNode(g, stationNode(station.id));
    const fix = station.fix;
    if (fix.kind === 'twoWalls') {
      const obsX = floor.observations.find((o) => o.id === fix.obsXId);
      const obsY = floor.observations.find((o) => o.id === fix.obsYId);
      for (const obs of [obsX, obsY]) {
        if (obs && obs.kind === 'perp' && obs.targetWallId) {
          addDep(g, stationNode(station.id), wallNode(obs.targetWallId));
        }
      }
    }
  }

  for (const obs of floor.observations) {
    if (selfFixing.has(obs.id)) continue;
    const stationNodeId = 'stationId' in obs ? stationNode(obs.stationId) : undefined;
    if (!stationNodeId) continue;
    for (const wallId of wallIdsTargetedBy(obs)) {
      addDep(g, wallNode(wallId), stationNodeId);
    }
  }

  return g;
}

export interface TopoSortResult {
  order: NodeId[];
  cycle?: NodeId[];
}

export function topoSort(graph: DependencyGraph): TopoSortResult {
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map<NodeId, number>();
  for (const n of graph.nodes) color.set(n, WHITE);

  const order: NodeId[] = [];
  const stack: NodeId[] = [];
  let cycle: NodeId[] | undefined;

  function visit(n: NodeId): boolean {
    const c = color.get(n);
    if (c === BLACK) return true;
    if (c === GRAY) {
      const idx = stack.indexOf(n);
      cycle = stack.slice(idx === -1 ? 0 : idx).concat(n);
      return false;
    }
    color.set(n, GRAY);
    stack.push(n);
    for (const dep of graph.deps.get(n) ?? []) {
      if (!visit(dep)) return false;
    }
    stack.pop();
    color.set(n, BLACK);
    order.push(n);
    return true;
  }

  for (const n of graph.nodes) {
    if (cycle) break;
    if (color.get(n) === WHITE) {
      if (!visit(n)) break;
    }
  }

  return cycle ? { order: [], cycle } : { order };
}
