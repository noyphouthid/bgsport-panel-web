begin;

-- One-time restart of the production queue: every unfinished job (waiting,
-- in production or awaiting the factory, held or not) is closed as sent to the
-- factory, so the queue counts only orders submitted after this runs.
--
-- Closed jobs earn no new piece credit: production_completed_at and
-- sent_to_factory_at stay as they were (null for jobs not yet laid), and the
-- summary only credits jobs with a completion time. Jobs already awaiting the
-- factory keep the credit they earned when their layout finished.
-- They stay visible under ສົ່ງໂຮງງານແລ້ວ and in the records list, with a note.
--
-- The run time is stored once in factory_production_queue_settings.backlog_closed_at.
-- Running this file again changes nothing, so it can never close newer orders.

alter table public.factory_production_queue_settings
  add column if not exists backlog_closed_at timestamptz;

do $$
declare
  v_closed_at timestamptz;
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('factory_production_queue_global_sequence', 0));
  update public.factory_production_queue_settings set backlog_closed_at = clock_timestamp()
  where backlog_closed_at is null
  returning backlog_closed_at into v_closed_at;
  if v_closed_at is null then
    raise notice 'Production queue backlog was already closed; nothing changed.';
    return;
  end if;

  update public.factory_production_queue_entries q set
    status = 'sent_to_factory',
    on_hold_at = null, on_hold_reason = null, on_hold_by_user_id = null,
    notes = concat_ws(E'\n', nullif(q.notes, ''), 'ປິດຄິວເກົ່າ ' || to_char(v_closed_at at time zone 'Asia/Vientiane', 'DD/MM/YYYY') || ' — ບໍ່ນັບຍອດວາງຜະລິດ'),
    updated_at = v_closed_at
  where q.status in ('queued', 'in_production', 'awaiting_factory')
    and public.is_current_factory_production_deposit(q.factory_deposit_order_id);
  get diagnostics v_count = row_count;
  raise notice 'Closed % unfinished production queue jobs.', v_count;
end $$;

commit;
