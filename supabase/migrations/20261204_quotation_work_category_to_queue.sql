begin;

-- A quotation linked to a design queue may choose a different work category.
-- The submitted category wins, and saving the quotation copies it back to the queue.
create or replace function public.link_workflow_customer()
returns trigger language plpgsql security invoker set search_path = public
as $$
declare q public.design_queue_entries; qt public.quotation_drafts;
begin
  if TG_TABLE_NAME = 'quotation_drafts' then
    if new.design_queue_entry_id is not null and (TG_OP = 'INSERT' or new.design_queue_entry_id is distinct from old.design_queue_entry_id) then
      select * into strict q from public.design_queue_entries where id = new.design_queue_entry_id;
      if TG_OP = 'UPDATE' and new.order_code is not distinct from old.order_code then
        -- A link-only change inherits the newly selected queue's code.
        new.order_code := q.type_code || '-' || q.order_no;
      else
        new.order_code := coalesce(nullif(btrim(new.order_code), ''), q.type_code || '-' || q.order_no);
      end if;
      new.customer_phone := coalesce(nullif(new.customer_phone, ''), q.customer_phone);
      new.customer_name := coalesce(nullif(new.customer_name, ''), q.customer_name);
      new.work_category := coalesce(new.work_category, q.work_category);
      -- Preserve the submitted design_deposit; queue payments never set or clear it.
    end if;
  else
    if nullif(new.quotation_draft_id, '') is not null and (TG_OP = 'INSERT' or new.quotation_draft_id is distinct from old.quotation_draft_id) then
      select * into strict qt from public.quotation_drafts where id::text = new.quotation_draft_id;
      new.design_queue_entry_id := qt.design_queue_entry_id;
      new.quotation_quote_no := qt.quote_no;
      if TG_OP = 'UPDATE' and new.order_code is not distinct from old.order_code then
        new.order_code := coalesce(nullif(btrim(qt.order_code), ''), new.order_code);
      else
        new.order_code := coalesce(nullif(btrim(new.order_code), ''), nullif(btrim(qt.order_code), ''));
      end if;
      new.customer_name := qt.customer_name;
      new.customer_phone := qt.customer_phone;
      new.work_category := qt.work_category;
      new.design_deposit := qt.design_deposit;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.link_workflow_customer() from public;

-- Runs as definer so staff who may save quotations but not edit the queue can
-- still keep the category in step. Only the linked queue's category changes.
create or replace function public.sync_quotation_work_category_to_queue()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.design_queue_entry_id is null or new.work_category is null then return null; end if;
  if TG_OP = 'UPDATE'
    and new.work_category is not distinct from old.work_category
    and new.design_queue_entry_id is not distinct from old.design_queue_entry_id then
    return null;
  end if;
  update public.design_queue_entries
     set work_category = new.work_category
   where id = new.design_queue_entry_id
     and work_category is distinct from new.work_category;
  return null;
end $$;
revoke all on function public.sync_quotation_work_category_to_queue() from public, anon, authenticated;

drop trigger if exists quotation_sync_queue_work_category on public.quotation_drafts;
create trigger quotation_sync_queue_work_category
  after insert or update of work_category, design_queue_entry_id on public.quotation_drafts
  for each row execute function public.sync_quotation_work_category_to_queue();

notify pgrst, 'reload schema';
commit;
