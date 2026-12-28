-- Run once in Press Box's own database: removes private sign-in keys from visits already saved.
update public.attribution_events set landing_url = split_part(landing_url, '?', 1)
 where landing_url ~* '[?&][^=&]*(token|code|next|otp|key|secret|invite)[^=&]*=';
