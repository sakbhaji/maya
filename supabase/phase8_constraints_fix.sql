-- ============================================================
-- GURUJI TRAVEL — PHASE 8 CHECK CONSTRAINTS ALIGNMENT
-- Safe & idempotent: aligns follow_ups & ai_agent_tasks CHECK
-- constraints with the live application status/verdict values.
-- ============================================================

do $$
begin
  if to_regclass('public.follow_ups') is not null then
    alter table public.follow_ups drop constraint if exists follow_ups_status_check;
    alter table public.follow_ups add constraint follow_ups_status_check
      check (status in (
        'Pending', 'pending',
        'scheduled',
        'Sent', 'sent',
        'Completed', 'completed', 'done',
        'Cancelled', 'cancelled', 'canceled'
      ));
  end if;
end $$;

do $$
begin
  if to_regclass('public.ai_agent_tasks') is not null then
    alter table public.ai_agent_tasks drop constraint if exists ai_agent_tasks_review_verdict_check;
    alter table public.ai_agent_tasks add constraint ai_agent_tasks_review_verdict_check
      check (review_verdict is null or review_verdict in (
        'Approved', 'Approved by Client', 'Rejected by Client',
        'Revision Requested', 'Pending', 'Awaiting Client Approval', 'No Action Needed'
      ));
  end if;
end $$;

notify pgrst, 'reload schema';
