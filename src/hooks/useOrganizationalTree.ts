import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { buildTreeStructure, buildTreeSnapshot, readTreePages, startTreeSnapshotSession, type TreeSnapshot, type TreeNode } from "@/lib/organizationalTreeSnapshot";

let treeChannelSequence = 0;

export function useOrganizationalTree(refreshKey: number) {
  const [snapshot, setSnapshot] = useState<TreeSnapshot | null>(null);
  const [error, setError] = useState(false);
  const sessionRef = useRef<ReturnType<typeof startTreeSnapshotSession<TreeSnapshot>> | null>(null);
  const lastRefreshKey = useRef(refreshKey);

  useEffect(() => {
    const session = startTreeSnapshotSession<TreeSnapshot>({
      load: async signal => {
        // Hidden/inactive children contribute only their existence to the old badge.
        // Their titles and other attributes are not needed for that calculation.
        const [nodes, links] = await Promise.all([
          readTreePages((from, to) => supabase.from("nodes")
            .select("id, parent_id, title, color, is_visible")
            .eq("is_visible", true).eq("is_active", true)
            .order("created_at", { ascending: true }).order("id", { ascending: true })
            .range(from, to).abortSignal(signal), signal),
          readTreePages((from, to) => supabase.from("nodes").select("id, parent_id")
            .order("id").range(from, to).abortSignal(signal), signal),
        ]);
        const structure = buildTreeStructure(nodes as TreeNode[]);
        const ids = structure.reachable.map(node => node.id);
        const tasks: { node_id: string | null; status: string; progress: number | null }[] = [];
        // Limit the filter URL and preserve per-node task scope; never fetch task contents.
        for (let i = 0; i < ids.length; i += 100) {
          const batch = ids.slice(i, i + 100);
          const page = await readTreePages((from, to) => supabase.from("tasks")
            .select("node_id, status, progress").in("node_id", batch)
            .order("id").range(from, to).abortSignal(signal), signal);
          tasks.push(...page);
        }
        return buildTreeSnapshot(structure, links, tasks);
      },
      subscribe: refresh => {
        const channel = supabase.channel(`organizational-tree-${++treeChannelSequence}`)
          .on("postgres_changes", { event: "*", schema: "public", table: "nodes" }, refresh)
          .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, refresh)
          .subscribe(status => { if (status === "SUBSCRIBED") refresh(); });
        const onVisible = () => { if (!document.hidden) refresh(); };
        document.addEventListener("visibilitychange", onVisible);
        window.addEventListener("online", refresh);
        return () => {
          document.removeEventListener("visibilitychange", onVisible);
          window.removeEventListener("online", refresh);
          void supabase.removeChannel(channel);
        };
      },
      onSnapshot: next => { setSnapshot(next); setError(false); },
      onError: () => setError(true),
    });
    sessionRef.current = session;
    return () => { sessionRef.current = null; session.stop(); };
  }, []);

  useEffect(() => {
    if (lastRefreshKey.current === refreshKey) return;
    lastRefreshKey.current = refreshKey;
    sessionRef.current?.refresh();
  }, [refreshKey]);

  return { snapshot, error };
}
