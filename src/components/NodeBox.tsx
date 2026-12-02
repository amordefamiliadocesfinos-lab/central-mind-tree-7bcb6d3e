import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Pencil, Plus, Trash2, X, Check, Move, ListTodo, Eye } from "lucide-react";
import { MoveNodeDialog } from "./MoveNodeDialog";
import { TasksDialog } from "./TasksDialog";
import { NodeEditDialog } from "./NodeEditDialog";
import type { NodeSummary } from "@/lib/organizationalTreeSnapshot";

interface Node {
  id: string;
  parent_id: string | null;
  title: string;
  color: "roxo" | "vermelho" | "amarelo" | "verde";
  is_visible: boolean;
}

interface NodeBoxProps {
  node: Node;
  children?: React.ReactNode;
  onNodeChange: () => void;
  onDialogOpenChange?: (open: boolean) => void;
  /** Sinal externo para recomputar badges/contagens sem depender da identidade de funções (evita loop de re-render/requests). */
  refreshKey?: number;
  summary?: NodeSummary;
}

export function NodeBox({ node, children, onNodeChange, onDialogOpenChange, refreshKey, summary }: NodeBoxProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editedTitle, setEditedTitle] = useState(node.title);
  const [isMoveDialogOpen, setIsMoveDialogOpen] = useState(false);
  const [isTasksDialogOpen, setIsTasksDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [localHasChildren, setHasChildren] = useState(false);
  const [localHasTasks, setHasTasks] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string | null>(null);
  const [localTaskCounts, setTaskCounts] = useState({
    estrutural: 0,
    andamento: 0,
    pendente: 0,
    concluido: 0
  });
  const [localAverageProgress, setAverageProgress] = useState<number | null>(null);
  const { toast } = useToast();
  const shared = summary !== undefined;
  const hasChildren = summary ? summary.hasChildren : localHasChildren;
  const hasTasks = summary ? summary.hasTasks : localHasTasks;
  const taskCounts = summary ? summary.taskCounts : localTaskCounts;
  const averageProgress = summary ? summary.averageProgress : localAverageProgress;

  useEffect(() => {
    if (shared) return;
    let mounted = true;
    
    const checkData = async () => {
      try {
        // Delay aleatório para evitar sobrecarga
        await new Promise(resolve => setTimeout(resolve, Math.random() * 150));
        
        if (!mounted) return;

        // Evitar HEAD requests (podem falhar e quebrar o Promise.all) e reduzir queries.
        // - children: só precisamos saber se existe pelo menos 1 filho
        // - tasks: já buscamos status/progress e conseguimos inferir se há tarefas
        const [childrenResult, allTasks] = await Promise.all([
          supabase
            .from("nodes")
            .select("id")
            .eq("parent_id", node.id)
            .limit(1),
          supabase
            .from("tasks")
            .select("status, progress")
            .eq("node_id", node.id)
        ]);

        if (mounted) {
          setHasChildren((childrenResult.data?.length || 0) > 0);
          setHasTasks((allTasks.data?.length || 0) > 0);
          
          // Contar tarefas por status e calcular progresso médio
          const counts = {
            estrutural: 0,
            andamento: 0,
            pendente: 0,
            concluido: 0
          };
          
          let totalProgress = 0;
          let taskCount = 0;
          
          (allTasks.data || []).forEach((task: { status: string; progress: number }) => {
            if (task.status === "estrutural") counts.estrutural++;
            else if (task.status === "andamento") counts.andamento++;
            else if (task.status === "pendente") counts.pendente++;
            else if (task.status === "concluído") counts.concluido++;
            
            totalProgress += task.progress || 0;
            taskCount++;
          });
          
          setTaskCounts(counts);
          setAverageProgress(taskCount > 0 ? Math.round(totalProgress / taskCount) : null);
        }
      } catch (error) {
        console.error("Erro ao verificar nó:", error);
      }
    };

    checkData();
    return () => { mounted = false; };
  }, [node.id, refreshKey, shared]);

  const colorMap = {
    roxo: { bg: "bg-node-roxo", text: "text-node-roxo-foreground" },
    vermelho: { bg: "bg-node-vermelho", text: "text-node-vermelho-foreground" },
    amarelo: { bg: "bg-node-amarelo", text: "text-node-amarelo-foreground" },
    verde: { bg: "bg-node-verde", text: "text-node-verde-foreground" },
  };

  const colors = colorMap[node.color];

  const handleAddSubnode = async () => {
    // Descobre o tipo do pai para inferir um tipo válido para o filho
    const { data: parent } = await supabase
      .from("nodes")
      .select("node_type")
      .eq("id", node.id)
      .maybeSingle();

    const parentType = (parent as any)?.node_type as string | null | undefined;
    let childType: "area" | "team" | "function";
    if (parentType === "root") childType = "area";
    else if (parentType === "area") childType = "area";
    else if (parentType === "team") childType = "team";
    else childType = "area";

    const { error } = await supabase.from("nodes").insert({
      parent_id: node.id,
      title: "Novo Nó",
      color: "roxo",
      node_type: childType,
    } as any);

    if (error) {
      toast({
        variant: "destructive",
        title: "Erro ao adicionar subnó",
        description: error.message,
      });
    } else {
      toast({ title: "Subnó adicionado" });
      onNodeChange();
    }
  };

  const handleSaveEdit = async () => {
    if (!editedTitle.trim()) {
      toast({
        variant: "destructive",
        title: "Título não pode estar vazio",
      });
      return;
    }

    const { error } = await supabase
      .from("nodes")
      .update({ title: editedTitle })
      .eq("id", node.id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Erro ao editar título",
        description: error.message,
      });
    } else {
      toast({ title: "Título atualizado" });
      setIsEditing(false);
      onNodeChange();
    }
  };

  const handleDelete = async () => {
    if (node.parent_id === null) {
      toast({
        variant: "destructive",
        title: "Não é possível arquivar o nó raiz",
      });
      return;
    }

    // Arquivamento lógico (sem restaurar) — substitui delete físico
    const { error } = await supabase
      .from("nodes")
      .update({ is_active: false } as any)
      .eq("id", node.id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Erro ao arquivar nó",
        description: error.message,
      });
    } else {
      toast({ title: "Nó arquivado" });
      onNodeChange();
    }
  };

  const handleToggleVisibility = async () => {
    const newVisibility = !node.is_visible;
    
    const { error } = await supabase
      .from("nodes")
      .update({ is_visible: newVisibility })
      .eq("id", node.id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Erro ao alterar visibilidade",
      });
      return;
    }

    // If making visible, also make all children visible
    if (newVisibility) {
      await supabase
        .from("nodes")
        .update({ is_visible: true })
        .eq("parent_id", node.id);
    }

    toast({ title: node.is_visible ? "Nó ocultado" : "Nó revelado" });
    onNodeChange();
  };

  const showChildren = async (id: string) => {
    const { error } = await supabase
      .from("nodes")
      .update({ is_visible: true })
      .eq("parent_id", id);

    if (error) {
      toast({
        variant: "destructive",
        title: "Erro ao mostrar filhos",
      });
      return;
    }

    toast({ title: "Filhos revelados" });
    onNodeChange();
  };

  if (!node.is_visible) {
    return (
      <button
        onClick={handleToggleVisibility}
        className="w-8 h-8 rounded-full border-2 border-muted-foreground/30 flex items-center justify-center hover:bg-muted/20 text-muted-foreground"
      >
        ○
      </button>
    );
  }

  return (
    <div className="flex flex-col items-center gap-2 md:gap-4">
      <div className="flex flex-col items-center">
        <div
          data-node-id={node.id}
          className={`${colors.bg} ${colors.text} rounded-lg md:rounded-xl p-2 md:p-4 min-w-[140px] md:min-w-[220px] node-box-enhanced border-2 border-background/50 relative backdrop-blur-sm`}
        >
          {hasTasks && (
            <div className="absolute top-1 md:top-2 right-1 md:right-2 w-2 md:w-2.5 h-2 md:h-2.5 rounded-full bg-background/60 ring-2 ring-background/30"></div>
          )}
          {hasChildren && (
            <div className="absolute bottom-1 md:bottom-1.5 right-1/2 translate-x-1/2 text-background/60 text-[10px] md:text-xs font-medium">
              ▾
            </div>
          )}
          {isEditing ? (
            <div className="flex items-center gap-2">
              <Input
                value={editedTitle}
                onChange={(e) => setEditedTitle(e.target.value)}
                className="h-8 bg-background/10 border-current"
                autoFocus
              />
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 hover:bg-background/20"
                onClick={handleSaveEdit}
              >
                <Check className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 hover:bg-background/20"
                onClick={() => {
                  setIsEditing(false);
                  setEditedTitle(node.title);
                }}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div 
                onClick={() => showChildren(node.id)}
                className="cursor-pointer hover:opacity-80 transition-opacity"
              >
                <h3 className="text-sm md:text-lg font-semibold text-center leading-tight">{node.title}</h3>
              </div>
              
              {/* Progress Indicator - hidden on mobile */}
              {averageProgress !== null && (
                <div className="hidden md:block px-2">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs opacity-70">Progresso</span>
                    <span className="text-xs font-semibold">{averageProgress}%</span>
                  </div>
                  <div className="w-full h-2 bg-background/30 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-background transition-all duration-300"
                      style={{ width: `${averageProgress}%` }}
                    />
                  </div>
                </div>
              )}
              
              <div className="flex gap-1 md:gap-2 justify-center flex-wrap">
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-6 w-6 md:h-8 md:w-8 hover:bg-background/20"
                  onClick={handleAddSubnode}
                >
                  <Plus className="h-3 w-3 md:h-4 md:w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-6 w-6 md:h-8 md:w-8 hover:bg-background/20"
                  onClick={() => {
                    setIsEditDialogOpen(true);
                    onDialogOpenChange?.(true);
                  }}
                >
                  <Pencil className="h-3 w-3 md:h-4 md:w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-6 w-6 md:h-8 md:w-8 hover:bg-background/20"
                  onClick={() => {
                    setIsMoveDialogOpen(true);
                    onDialogOpenChange?.(true);
                  }}
                  title="Mover nó"
                >
                  <Move className="h-3 w-3 md:h-4 md:w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-6 w-6 md:h-8 md:w-8 hover:bg-background/20"
                  onClick={() => {
                    setIsTasksDialogOpen(true);
                    onDialogOpenChange?.(true);
                  }}
                >
                  <ListTodo className="h-3 w-3 md:h-4 md:w-4" />
                </Button>
                {node.parent_id !== null && (
                  <>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 md:h-8 md:w-8 hover:bg-background/20"
                      onClick={handleToggleVisibility}
                    >
                      <Eye className="h-3 w-3 md:h-4 md:w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 md:h-8 md:w-8 hover:bg-background/20"
                      onClick={handleDelete}
                      title="Arquivar nó"
                    >
                      <Trash2 className="h-3 w-3 md:h-4 md:w-4" />
                    </Button>
                  </>
                )}
              </div>
              
              {/* Task Status Indicators */}
              <div className="flex gap-1 md:gap-2 justify-center mt-1 md:mt-2 pt-1 md:pt-2 border-t border-current/20">
                {/* Estrutural - Roxo */}
                <button 
                  onClick={() => {
                    const newFilter = filterStatus === "estrutural" ? null : "estrutural";
                    setFilterStatus(newFilter);
                    setIsTasksDialogOpen(true);
                    onDialogOpenChange?.(true);
                  }}
                  className={`w-5 h-5 md:w-8 md:h-8 rounded-full flex items-center justify-center text-[10px] md:text-xs font-semibold cursor-pointer hover:opacity-80 transition-opacity ${
                    taskCounts.estrutural > 0 
                      ? 'bg-node-roxo text-node-roxo-foreground' 
                      : 'bg-background/20 text-current/40'
                  }`}
                >
                  {taskCounts.estrutural}
                </button>
                
                {/* Em Andamento - Vermelho */}
                <button 
                  onClick={() => {
                    const newFilter = filterStatus === "andamento" ? null : "andamento";
                    setFilterStatus(newFilter);
                    setIsTasksDialogOpen(true);
                    onDialogOpenChange?.(true);
                  }}
                  className={`w-5 h-5 md:w-8 md:h-8 rounded-full flex items-center justify-center text-[10px] md:text-xs font-semibold cursor-pointer hover:opacity-80 transition-opacity ${
                    taskCounts.andamento > 0 
                      ? 'bg-node-vermelho text-node-vermelho-foreground' 
                      : 'bg-background/20 text-current/40'
                  }`}
                >
                  {taskCounts.andamento}
                </button>
                
                {/* Pendente - Amarelo */}
                <button 
                  onClick={() => {
                    const newFilter = filterStatus === "pendente" ? null : "pendente";
                    setFilterStatus(newFilter);
                    setIsTasksDialogOpen(true);
                    onDialogOpenChange?.(true);
                  }}
                  className={`w-5 h-5 md:w-8 md:h-8 rounded-full flex items-center justify-center text-[10px] md:text-xs font-semibold cursor-pointer hover:opacity-80 transition-opacity ${
                    taskCounts.pendente > 0 
                      ? 'bg-node-amarelo text-node-amarelo-foreground' 
                      : 'bg-background/20 text-current/40'
                  }`}
                >
                  {taskCounts.pendente}
                </button>
                
                {/* Concluído - Verde */}
                <button 
                  onClick={() => {
                    const newFilter = filterStatus === "concluído" ? null : "concluído";
                    setFilterStatus(newFilter);
                    setIsTasksDialogOpen(true);
                    onDialogOpenChange?.(true);
                  }}
                  className={`w-5 h-5 md:w-8 md:h-8 rounded-full flex items-center justify-center text-[10px] md:text-xs font-semibold cursor-pointer hover:opacity-80 transition-opacity ${
                    taskCounts.concluido > 0 
                      ? 'bg-node-verde text-node-verde-foreground' 
                      : 'bg-background/20 text-current/40'
                  }`}
                >
                  {taskCounts.concluido}
                </button>
              </div>
            </div>
          )}
        </div>
        {children && <div className="w-0.5 h-4 md:h-8 node-connector rounded-full"></div>}
      </div>
      {children && (
        <div className="flex gap-3 md:gap-10 items-start relative">{children}</div>
      )}

      <MoveNodeDialog
        open={isMoveDialogOpen}
        onOpenChange={(open) => {
          setIsMoveDialogOpen(open);
          onDialogOpenChange?.(open);
        }}
        node={node}
        onNodeMoved={onNodeChange}
      />

      <TasksDialog
        open={isTasksDialogOpen}
        onOpenChange={(open) => {
          setIsTasksDialogOpen(open);
          if (!open) {
            setFilterStatus(null);
          }
          onDialogOpenChange?.(open);
        }}
        nodeId={node.id}
        nodeTitle={node.title}
        onTasksChange={onNodeChange}
        filterStatus={filterStatus}
      />

      <NodeEditDialog
        open={isEditDialogOpen}
        onOpenChange={(open) => {
          setIsEditDialogOpen(open);
          onDialogOpenChange?.(open);
        }}
        node={node}
        onNodeChange={onNodeChange}
      />
    </div>
  );
}