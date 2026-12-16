import { readAllRows, readSessionChildren } from "../data/readRows";

/** Reused by Dashboard, Performance and Results. No API default-page truncation. */
export async function readOwnSessionHistory<T extends { id: string }, M, C = never>(db: any, userId: string, options: { sessionSelect?: string; courses?: boolean } = {}) {
  const sessions = await readAllRows<T>((from,to) => db.from("sessions").select(options.sessionSelect || "*").eq("user_id",userId).order("id").range(from,to));
  const ids = sessions.map(session => session.id);
  const [misses,courses] = await Promise.all([
    readSessionChildren<M>(ids,(batch,from,to) => db.from("misses").select("session_id,missed_target").in("session_id",batch).order("id").range(from,to)),
    options.courses ? readSessionChildren<C>(ids,(batch,from,to) => db.from("session_courses").select("session_id").in("session_id",batch).order("id").range(from,to)) : Promise.resolve([] as C[]),
  ]);
  return { sessions, misses, courses };
}

export function readOwnPracticeHistory<T>(db: any, userId: string) {
  return readAllRows<T>((from,to) => db.from("training_logs").select("id,date,targets_fired,hits,discipline,location,notes,source_type,created_at,upgraded_session_id").eq("owner_user_id",userId).eq("source_type", "simple_training")
    .is("upgraded_session_id", null).order("id").range(from,to));
}
