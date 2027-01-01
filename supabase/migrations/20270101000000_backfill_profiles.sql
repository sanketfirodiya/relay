-- Users may have signed up before the profiles trigger was deployed.
insert into public.profiles (id, email, display_name)
select id, email, split_part(email, '@', 1)
from auth.users
where email is not null
on conflict (id) do nothing;
