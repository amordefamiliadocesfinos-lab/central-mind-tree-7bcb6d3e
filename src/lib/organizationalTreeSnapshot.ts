export interface TreeNode {
  id: string;
  parent_id: string | null;
  title: string;
  color: "roxo" | "vermelho" | "amarelo" | "verde";
  is_visible: boolean;
}

export type NodeSummary = {
  hasChildren: boolean;
  hasTasks: boolean;
  taskCounts: { estrutural: number; andamento: number; pendente: number; concluido: number };
  averageProgress: number | null;
};
type NodeLink = { id: string; parent_id: string | null };
type TaskMetric = { node_id: string | null; status: string; progress: number | null };

export type TreeStructure = {
  root: TreeNode | null;
  childrenByParent: Map<string, TreeNode[]>;
  reachable: TreeNode[];
};
export type TreeSnapshot = TreeStructure & { summaryById: Map<string, NodeSummary> };

// Input is already filtered to active/visible rows and ordered by created_at.
// Preserve the old single-root rule and exclude descendants of hidden parents.
export function buildTreeStructure(nodes: TreeNode[]): TreeStructure {
  const roots = nodes.filter(n => n.parent_id === null);
  if (roots.length > 1) throw new Error("Mais de um nó raiz ativo e visível");
  const root = roots[0] ?? null;
  const byParent = new Map<string, TreeNode[]>();
  for (const node of nodes) {
    if (node.parent_id === null) continue;
    const list = byParent.get(node.parent_id) ?? [];
    list.push(node);
    byParent.set(node.parent_id, list);
  }
  const childrenByParent = new Map<string, TreeNode[]>();
  const reachable: TreeNode[] = [];
  const seen = new Set<string>();
  const visit = (node: TreeNode) => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    reachable.push(node);
    const children = (byParent.get(node.id) ?? []).filter(n => !seen.has(n.id));
    childrenByParent.set(node.id, children);
    children.forEach(visit);
  };
  if (root) visit(root);
  return { root, childrenByParent, reachable };
}

export function buildTreeSnapshot(structure: TreeStructure, links: NodeLink[], tasks: TaskMetric[]): TreeSnapshot {
  const parents = new Set(links.map(n => n.parent_id));
  const groups = new Map<string, { count: number; progress: number; counts: NodeSummary["taskCounts"] }>();
  for (const task of tasks) {
    if (!task.node_id) continue;
    const group = groups.get(task.node_id) ?? { count: 0, progress: 0, counts: { estrutural: 0, andamento: 0, pendente: 0, concluido: 0 } };
    if (task.status === "estrutural") group.counts.estrutural++;
    else if (task.status === "andamento") group.counts.andamento++;
    else if (task.status === "pendente") group.counts.pendente++;
    else if (task.status === "concluído") group.counts.concluido++;
    group.count++;
    group.progress += task.progress || 0;
    groups.set(task.node_id, group);
  }
  const summaryById = new Map<string, NodeSummary>();
  for (const node of structure.reachable) {
    const group = groups.get(node.id);
    summaryById.set(node.id, {
      hasChildren: parents.has(node.id),
      hasTasks: !!group?.count,
      taskCounts: group?.counts ?? { estrutural: 0, andamento: 0, pendente: 0, concluido: 0 },
      averageProgress: group ? Math.round(group.progress / group.count) : null,
    });
  }
  return { ...structure, summaryById };
}

export async function readTreePages<T>(load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, signal: AbortSignal, pageSize = 500): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    if (signal.aborted) throw new Error("Tree read cancelled");
    const { data, error } = await load(from, from + pageSize - 1);
    if (error || !data) throw new Error("Não foi possível carregar a árvore");
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

// One in-flight snapshot and at most one queued refresh. No global cache.
export function startTreeSnapshotSession<T>({
  load, subscribe, onSnapshot, onError, timeoutMs = 15000,
}: {
  load: (signal: AbortSignal) => Promise<T>;
  subscribe: (refresh: () => void) => () => void;
  onSnapshot: (snapshot: T) => void;
  onError: () => void;
  timeoutMs?: number;
}) {
  let stopped = false, running = false, queued = false;
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    if (stopped) return;
    if (running) { queued = true; return; }
    running = true;
    const request = new AbortController();
    controller = request;
    void (async () => {
      try {
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => { reject(new Error("Tree read timed out")); request.abort(); }, timeoutMs);
        });
        const snapshot = await Promise.race([load(request.signal), timeout]);
        if (!stopped) onSnapshot(snapshot);
      } catch {
        request.abort();
        if (!stopped) onError();
      } finally {
        clearTimeout(timer);
        timer = undefined;
        controller = undefined;
        running = false;
        if (!stopped && queued) { queued = false; refresh(); }
      }
    })();
  };
  const unsubscribe = subscribe(refresh);
  refresh();
  return {
    refresh,
    stop() {
      stopped = true;
      queued = false;
      clearTimeout(timer);
      controller?.abort();
      unsubscribe();
    },
  };
}
