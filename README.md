# Sổ sách Gia Huệ

Web tĩnh. Không cần cài gói hoặc chạy lệnh build.

1. Giải nén và đẩy toàn bộ nội dung vào thư mục gốc của repo GitHub.
2. Chọn Settings → Pages → Deploy from a branch → main → / (root) → Save.
3. Mở URL GitHub Pages. Để dùng chức năng đối chiếu mã số thuế khi import, nhập mã trong menu Mã số thuế.

Để chuyển số liệu từ website cũ, chọn Sao lưu dữ liệu ở website cũ, sau đó Khôi phục bản sao ở website mới. File sao lưu JSON chứa dữ liệu kế toán. Giữ file này ngoài repo.

Để chạy thử trên máy, mở terminal tại thư mục chứa index.html và chạy `python -m http.server 8000`. Truy cập http://localhost:8000 trong trình duyệt.
