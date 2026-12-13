begin;
do $$
declare owner_id uuid; blocked boolean:=false;
begin
 select user_id into owner_id from public.sessions limit 1;
 begin
 insert into public.sessions(user_id,name,discipline,session_type,own_score,total_targets) values(owner_id,'Validation test','Compak Sporting','Competition',82,25);
 exception when check_violation then blocked:=true; end;
 assert blocked,'82 hits on 25 clays must fail';
end $$;
rollback;
