import type { SceneHistory, ScenePatch } from "../../../packages/core/src/index.ts";
import { sameWorkflowValue } from "../../../packages/core/src/workflowScene.ts";
import type { StudioProjectOperations } from "./projectStore/operations.ts";
import { checkProjectLiveScope, type ProjectLiveScope } from "./projectStore/scope.ts";
import { sameProjectGuard, type Commit, type ProjectHead } from "./projectStore/records.ts";
import { matchesSavedHead, projectConflict } from "./projectWriteSet.ts";
import { workflowIsInterior } from "./workflowRunGraph.ts";
import { interiorExecutionScene } from "./workflowExecutionInterior.ts";

/** A shell-diff approval is consumed only by the workflow commit. Generic agent transactions guard their own writes. */
export async function agentShellWriteGuard(ops: StudioProjectOperations, head: ProjectHead, activeWorkflow: Commit["guard"],
  patch: ScenePatch, history: SceneHistory, scope: ProjectLiveScope) {
  if (!activeWorkflow || activeWorkflow.archived) return;
  // Cold moves expose their net cell delta lazily. A metadata-only move can still change the lock.
  const checkCells = patch.kind === "append" || patch.from.blockRevision !== patch.to.blockRevision;
  const hasWorkflow = Object.hasOwn(patch, "workflow");
  if (!checkCells && !hasWorkflow) return;
  // Project CAS binds additions to cells that were empty in the observed scene.
  const appendCells = patch.kind === "append" && !hasWorkflow ? patch.cells : undefined;
  if (appendCells && !appendCells.some(cell => cell.before)) return;
  const { project, run: row } = await ops.sides.workflowProjectState(head.id, scope);
  if (!matchesSavedHead(project, head) || !row || row.archived || !sameProjectGuard(activeWorkflow, row.run)) {
    throw projectConflict(project);
  }
  const { run } = row;
  if (!run.shellSource || !run.currentInstance || !protectsFitout(run)) return;

  const scene = interiorExecutionScene(run, history.workflowState());
  if (run.shellSource === "shell_lock" && !scene.shellLock) return;
  const workflow = patch.workflow;
  if (workflow && !sameWorkflowValue(workflow.before.shellLock, workflow.after.shellLock)) {
    throw new Error("An active workflow protects the shell lock. Use workflow rollback to change it.");
  }
  if (!checkCells) return;
  const { protectedShellAt } = await import("@voxel/workflow-kernel/workflowCandidateBatch");
  if (patch.kind === "move") checkProjectLiveScope(scope);
  const protectedAt = protectedShellAt(run.shellSource, scene);
  for (const { before, position } of appendCells ?? patch.cells) {
    if (!before) continue;
    const block = history.blockAt(position);
    if (block && protectedAt(block)) {
      throw new Error(`The active workflow protects shell cell (${position.x},${position.y},${position.z}). Submit a candidate through the interior build for shell review.`);
    }
  }
}

function protectsFitout(run: import("../../../packages/core/src/workflow.ts").WorkflowRun) {
  return Object.values(run.nodes).some(node => node.enabled && workflowIsInterior(run, node.nodeId));
}
