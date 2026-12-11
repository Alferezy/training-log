-- Run once in Supabase SQL Editor.
-- Required by the app's conflict-safe upserts. This deliberately does not alter RLS.
create unique index if not exists workouts_user_client_id_uidx
  on public.workouts (user_id, client_id);

create unique index if not exists user_training_state_user_id_uidx
  on public.user_training_state (user_id);
