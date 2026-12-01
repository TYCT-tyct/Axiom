import { consoleApi, unwrap, unwrapEmpty } from "@axiom/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { announcementsQuery, inboxKey } from "./queries";

// The marks of the inbox, shared by the bell and the page. Whatever one changes, the counts, the lists and the
// announcements are asked for again, so the bell and the page agree after any mark.
export function useInboxMarks() {
  const client = useQueryClient();
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: inboxKey }),
      client.invalidateQueries({ queryKey: announcementsQuery.queryKey }),
    ]);
  return {
    notice: useMutation({
      mutationFn: (id: string) =>
        unwrapEmpty(consoleApi.POST("/api/console/v1/inbox/{notice_id}/read", { params: { path: { notice_id: id } } })),
      onSuccess: refresh,
    }),
    allNotices: useMutation({
      mutationFn: () => unwrap(consoleApi.POST("/api/console/v1/inbox/read-all")),
      onSuccess: refresh,
    }),
    announcement: useMutation({
      mutationFn: (id: string) =>
        unwrapEmpty(
          consoleApi.POST("/api/console/v1/announcements/{announcement_id}/read", {
            params: { path: { announcement_id: id } },
          }),
        ),
      onSuccess: refresh,
    }),
    allAnnouncements: useMutation({
      mutationFn: () => unwrap(consoleApi.POST("/api/console/v1/announcements/read-all")),
      onSuccess: refresh,
    }),
  };
}
