-- seed_demo_users.sql — run ONCE in Supabase SQL editor AFTER the migrations.
-- Creates three demo logins. CHANGE THE PASSWORDS before showing to anyone outside.
--   owner@doming.demo  / DemoOwner#2026   (Owner)
--   staff@doming.demo  / DemoStaff#2026   (Staff, Main Branch)
--   viewer@doming.demo / DemoViewer#2026  (Viewer)
do $$
declare
  u record;
  v_id uuid;
begin
  for u in select * from (values
    ('owner@doming.demo',  'DemoOwner#2026',  'Owner',  'owner'),
    ('staff@doming.demo',  'DemoStaff#2026',  'Staff',  'staff'),
    ('viewer@doming.demo', 'DemoViewer#2026', 'Viewer', 'viewer')
  ) as t(email, pw, full_name, role)
  loop
    select id into v_id from auth.users where email = u.email;
    if v_id is null then
      v_id := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                              raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                              confirmation_token, email_change, email_change_token_new, recovery_token)
      values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', u.email,
              extensions.crypt(u.pw, extensions.gen_salt('bf')), now(),
              '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', u.full_name),
              now(), now(), '', '', '', '');
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), v_id, v_id::text,
              jsonb_build_object('sub', v_id::text, 'email', u.email, 'email_verified', true),
              'email', now(), now(), now());
    end if;
    -- profile is created by trigger; set role + branch
    update public.profiles
       set role = u.role::public.app_role,
           full_name = u.full_name,
           branch_id = (select id from public.branches where code = 'MAIN')
     where id = v_id;
  end loop;
end $$;
