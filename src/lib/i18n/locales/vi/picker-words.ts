const pickerWords: Record<string, string> = {
  "A source couldn't be reached": "Không thể kết nối tới một nguồn",
  "{n} sources couldn't be reached": "Không thể kết nối tới {n} nguồn",
  "No source played": "Không nguồn nào phát được",
  "Harbor tried the sources it found for {title}, and none of them played.":
    "Harbor đã thử các nguồn tìm thấy cho {title}, nhưng không nguồn nào phát được.",
  "No source starts by itself": "Không nguồn nào tự bắt đầu",
  "Harbor found sources for {title}, but none that it starts without asking. You can pick one yourself.":
    "Harbor đã tìm thấy nguồn cho {title}, nhưng không có nguồn nào được phát mà không hỏi. Bạn có thể tự chọn một nguồn.",
  "No addon has a source for {title}.": "Không tiện ích bổ sung nào có nguồn cho {title}.",
  "Often it is one of these:": "Thường là do một trong những lý do sau:",
  "A debrid key (TorBox, Real-Debrid and others) is missing or has expired.":
    "Khóa debrid (TorBox, Real-Debrid và các dịch vụ khác) bị thiếu hoặc đã hết hạn.",
  "No stream addon is installed (Torrentio, Comet, MediaFusion).":
    "Chưa cài tiện ích bổ sung nguồn phát nào (Torrentio, Comet, MediaFusion).",
  "The title is too new, and no source has it yet.": "Nội dung này quá mới và chưa nguồn nào có.",
  "Open the source list": "Mở danh sách nguồn",
  "Searching streams": "Đang tìm nguồn phát",
  "Real-Debrid, TorBox, AllDebrid and Premiumize all have short outages in which they send no links. Wait a few minutes and try again, or look at the status page of your service.":
    "Real-Debrid, TorBox, AllDebrid và Premiumize đôi khi gặp gián đoạn ngắn và không gửi liên kết. Hãy đợi vài phút rồi thử lại, hoặc xem trang trạng thái của dịch vụ bạn dùng.",
  "Auto-play peer-to-peer sources from now on": "Từ nay tự động phát các nguồn peer-to-peer",
  "Stream via P2P": "Phát qua P2P",
  "Back to sources": "Quay lại danh sách nguồn",
  "Your debrid had a problem with this torrent. Pick a different source or try again.":
    "Dịch vụ debrid của bạn gặp sự cố với torrent này. Hãy chọn nguồn khác hoặc thử lại.",
  "Your debrid couldn't produce a playable link for this file. Pick a different source or try again.":
    "Dịch vụ debrid của bạn không tạo được liên kết phát cho tệp này. Hãy chọn nguồn khác hoặc thử lại.",
  "blocked by the network policy": "bị chính sách mạng chặn",
  "timed out": "hết thời gian chờ",
  "returned an error": "trả về lỗi",
  "couldn't be reached": "không kết nối được",
  "Sources unavailable": "Nguồn không khả dụng",
  "The service refused the request, so there was nothing for the plugin to return.":
    "Dịch vụ đã từ chối yêu cầu nên plugin không có gì để trả về.",
  "Torrents are disabled in settings. Uncached streams will not play unless they come from a debrid service or a direct link.":
    "Torrent đang tắt trong cài đặt. Nguồn chưa có trong bộ nhớ đệm chỉ phát được nếu đến từ dịch vụ debrid hoặc liên kết trực tiếp.",
  "Switch quality": "Đổi chất lượng",
  "Quality labels come from addons": "Nhãn chất lượng do tiện ích bổ sung cung cấp",
  "The resolution is what the addon says it is, and some addons are wrong. 1080p or 4K on a film that is still in cinemas is often a recording from the cinema. Harbor ranks clear mismatches lower. If the first source looks odd, pick another one from the list.":
    "Độ phân giải là do tiện ích bổ sung cho biết, và một số tiện ích ghi sai. 1080p hoặc 4K của một phim còn đang chiếu rạp thường là bản quay trong rạp. Harbor xếp những nguồn sai rõ ràng xuống thấp hơn. Nếu nguồn đầu tiên trông lạ, hãy chọn nguồn khác trong danh sách.",
  "{name} could not be reached": "Không thể kết nối tới {name}",
  "So Harbor cannot tell whether this title has sources. Try again in a moment.":
    "Vì vậy Harbor không biết nội dung này có nguồn hay không. Hãy thử lại sau giây lát.",
  "Still waiting for {names}": "Vẫn đang chờ {names}",
  "wrong title": "sai nội dung",
  "Cam Recording": "Bản quay trong rạp",
  "Standard Def": "Độ nét tiêu chuẩn",
  "Theater Capture": "Quay tại rạp",
  "Show {language} only": "Chỉ hiện {language}",
  "{language} only · +{n}": "Chỉ {language} · +{n}",
};

export default pickerWords;
