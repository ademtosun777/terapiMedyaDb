alter table public.collection_plan_templates
  drop constraint collection_plan_templates_remainder_method_check,
  add constraint collection_plan_templates_remainder_method_check
    check (remainder_method in ('withholding', 'invoiced', 'cash'));
