-- document_level() is used inside admin functions and the daily job. Signed-in users do not need
-- to call it directly (it would tell anyone a company's document status); the admin screen works
-- the level out from the documents it already reads.
revoke execute on function public.document_level(uuid, date) from authenticated;
