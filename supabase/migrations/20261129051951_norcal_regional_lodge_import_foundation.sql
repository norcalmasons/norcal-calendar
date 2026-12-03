alter table public.lodges drop constraint lodges_migration_division_iv_only;
alter table public.lodges add column meeting_schedule_source text;
comment on column public.lodges.meeting_schedule_source is 'Original directory schedule text; not an executable recurrence rule. Unsupported or conflicting schedules require review before automatic listing.';