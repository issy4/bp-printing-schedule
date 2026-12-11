type UnassignedRow = {
  block_id: string
  manual_kind?: string | null
  print_item_created_at?: string | null
}

export function sortUnassignedManualFirst<T extends UnassignedRow>(rows: readonly T[]): T[] {
  const manual = rows.filter(row => !!row.manual_kind)
  const normal = rows.filter(row => !row.manual_kind)
  const created = (row: T) => Date.parse(row.print_item_created_at ?? "") || 0
  manual.sort((a, b) =>
    created(b) - created(a) ||
    (b.print_item_created_at ?? "").localeCompare(a.print_item_created_at ?? "") ||
    a.block_id.localeCompare(b.block_id)
  )
  return [...manual, ...normal]
}
