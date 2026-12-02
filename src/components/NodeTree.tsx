import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { NodeBox } from "./NodeBox";
import { useToast } from "@/hooks/use-toast";
import type { TreeSnapshot } from "@/lib/organizationalTreeSnapshot";

interface Node {
  id: string;
  parent_id: string | null;
  title: string;
  color: "roxo" | "vermelho" | "amarelo" | "verde";
  is_visible: boolean;
}

interface NodeTreeProps {
  parentId: string | null;
  onNodeChange: () => void;
  onDialogOpenChange?: (open: boolean) => void;
  /** Sinal externo para forçar refetch (ex: botão Atualizar). */
  refreshKey?: number;
  snapshot?: TreeSnapshot;
}

export function NodeTree({ parentId, onNodeChange, onDialogOpenChange, refreshKey, snapshot }: NodeTreeProps) {
  const [localNodes, setNodes] = useState<Node[]>([]);
  const shared = snapshot !== undefined;
  const nodes = snapshot ? (parentId ? snapshot.childrenByParent.get(parentId) ?? [] : []) : localNodes;
  const { toast } = useToast();

  const fetchChildren = async () => {
    const { data, error } = await supabase
      .from("nodes")
      .select("*")
      .eq("parent_id", parentId)
      .eq("is_visible", true)
      .eq("is_active", true)
      .order("created_at", { ascending: true });

    if (error) {
      toast({
        variant: "destructive",
        title: "Erro ao carregar nós",
        description: error.message,
      });
    } else {
      setNodes((data || []) as Node[]);
    }
  };

  useEffect(() => {
    if (shared) return;
    fetchChildren();

    // Configurar realtime para atualizações automáticas
    const filter = parentId ? `parent_id=eq.${parentId}` : 'parent_id=is.null';
    const channel = supabase
      .channel(`nodes-${parentId || 'root'}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'nodes',
          filter: filter
        },
        () => {
          fetchChildren();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [parentId, refreshKey, shared]);

  const handleNodeChange = () => {
    if (!shared) fetchChildren();
    onNodeChange();
  };

  if (nodes.length === 0) return null;

  return (
    <>
      {nodes.map((node) => (
        <NodeBox 
          key={node.id} 
          node={node} 
          onNodeChange={handleNodeChange}
          onDialogOpenChange={onDialogOpenChange}
          refreshKey={refreshKey}
          summary={snapshot?.summaryById.get(node.id)}
        >
          <NodeTree 
            parentId={node.id} 
            onNodeChange={onNodeChange}
            onDialogOpenChange={onDialogOpenChange}
            refreshKey={refreshKey}
            snapshot={snapshot}
          />
        </NodeBox>
      ))}
    </>
  );
}