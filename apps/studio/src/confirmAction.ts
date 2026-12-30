export async function confirmAction(message: string): Promise<boolean> {
  // Tauri supplies an asynchronous IPC implementation of window.confirm.
  const answer = window.confirm(message) as boolean | Promise<boolean>;
  return (await answer) === true;
}
