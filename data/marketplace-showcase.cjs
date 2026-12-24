// Bộ dữ liệu mẫu "showcase". Toàn bộ Shop, người mua, đánh giá và tin nhắn đều là nhân vật tự viết cho bản demo.
// Ảnh là ảnh miễn phí bản quyền đã có trong frontend/public/catalog (nguồn: sources.json, diverse-sources.json).
// Không lấy tên, mô tả, ảnh hay số liệu của sàn nào khác.

const categories = ['Thời trang nam', 'Thời trang nữ', 'Mẹ & Bé', 'Giày dép', 'Túi & phụ kiện', 'Đồng hồ & trang sức',
  'Thiết bị điện tử', 'Nhà cửa & đời sống', 'Nhà bếp', 'Góc làm việc', 'Chăm sóc cá nhân'];

// axes: trục phân loại. "option" là "Phân loại" tự do (combo, dung tích…), không bắt buộc.
const LETTER = ['S', 'M', 'L', 'XL'];
const types = {
  ao_nam: { name: 'Áo nam', category: 'Thời trang nam', axes: { color: true, size: LETTER } },
  quan_nam: { name: 'Quần nam', category: 'Thời trang nam', axes: { color: true, size: ['M', 'L', 'XL', '29', '30', '31', '32'] } },
  ao_nu: { name: 'Áo nữ', category: 'Thời trang nữ', axes: { color: true, size: ['S', 'M', 'L'] } },
  dam: { name: 'Đầm, váy', category: 'Thời trang nữ', axes: { color: true, size: ['S', 'M', 'L'] } },
  do_be: { name: 'Quần áo trẻ em', category: 'Mẹ & Bé', axes: { color: true, size: ['80', '90', '100', '110', '120'] } },
  giay_be: { name: 'Giày trẻ em', category: 'Mẹ & Bé', axes: { color: true, size: ['19', '20', '21', '26', '27', '28', '29', '30'] } },
  do_choi: { name: 'Đồ dùng cho bé', category: 'Mẹ & Bé', axes: { option: true } },
  giay: { name: 'Giày', category: 'Giày dép', axes: { color: true, size: ['36', '37', '38', '39', '40', '41', '42', '43'] } },
  tui: { name: 'Túi xách', category: 'Túi & phụ kiện', axes: { option: true } },
  balo: { name: 'Balo', category: 'Túi & phụ kiện', axes: { option: true } },
  phu_kien: { name: 'Phụ kiện thời trang', category: 'Túi & phụ kiện', axes: { option: true } },
  dong_ho: { name: 'Đồng hồ', category: 'Đồng hồ & trang sức', axes: { option: true } },
  trang_suc: { name: 'Trang sức', category: 'Đồng hồ & trang sức', axes: { option: true } },
  am_thanh: { name: 'Tai nghe, loa, micro', category: 'Thiết bị điện tử', axes: { option: true } },
  dien_tu: { name: 'Phụ kiện điện thoại, máy ảnh', category: 'Thiết bị điện tử', axes: { option: true } },
  trang_tri: { name: 'Trang trí nhà cửa', category: 'Nhà cửa & đời sống', axes: { option: true } },
  noi_that: { name: 'Nội thất', category: 'Nhà cửa & đời sống', axes: { option: true } },
  bep: { name: 'Dụng cụ nhà bếp', category: 'Nhà bếp', axes: { option: true } },
  ban_an: { name: 'Đồ uống, bàn ăn', category: 'Nhà bếp', axes: { option: true } },
  van_phong: { name: 'Văn phòng phẩm, bàn làm việc', category: 'Góc làm việc', axes: { option: true } },
  lam_dep: { name: 'Chăm sóc da, cơ thể', category: 'Chăm sóc cá nhân', axes: { option: true } },
  nen_thom: { name: 'Nến thơm, thư giãn', category: 'Chăm sóc cá nhân', axes: { option: true } },
};

const stores = [
  { key: 'AN', owner: 'owner.a', ownerName: 'Lê Hoài An', name: 'An Nhiên Studio', fee: 20000, logo: 'rack-of-blank-tshirts', from: ['Thành phố Huế', 'Phường Phú Xuân', '27 Đường Hoa Giấy'],
    about: 'Đồ nam cơ bản, dễ phối, mặc mỗi ngày.\nLên đơn trước 16:00 gửi trong ngày. Sai cỡ được đổi trong 7 ngày, còn mác và chưa giặt.' },
  { key: 'MX', owner: 'owner.b', ownerName: 'Phan Thanh Vân', name: 'Mây Xanh Living', fee: 30000, logo: 'plants-and-table-decorations', from: ['Thành phố Đà Nẵng', 'Phường Hải Châu', '102 Đường Sóng Biếc'],
    about: 'Đồ trang trí, nội thất nhỏ và góc làm việc.\nHàng dễ vỡ được bọc hai lớp chống sốc. Vui lòng quay lại lúc mở hộp để Shop hỗ trợ nhanh hơn.' },
  { key: 'NT', owner: 'shop.nangtho', ownerName: 'Đỗ Khánh Thi', name: 'Nàng Thơ Boutique', fee: 18000, logo: 'polka-dot-summer-dress', from: ['Thành phố Hồ Chí Minh', 'Phường Bình Dương', '9 Đường Lụa'],
    about: 'Đầm váy tự thiết kế, may số lượng ít.\nMỗi mẫu đều có bảng số đo. Nhắn chiều cao, cân nặng để Shop chọn cỡ giúp bạn.' },
  { key: 'BP', owner: 'shop.buocpho', ownerName: 'Trịnh Quốc Bảo', name: 'Bước Phố', fee: 25000, logo: 'pair-of-black-and-white-sneakers', from: ['Thành phố Hà Nội', 'Phường Cầu Giấy', '55 Ngõ Dây Giày'],
    about: 'Giày, balo và nón cho người thích đi bộ.\nCó sẵn đủ cỡ 36 đến 43. Được thử giày trong nhà, chưa ra đường thì vẫn đổi cỡ được.' },
  { key: 'KD', owner: 'shop.keodeo', ownerName: 'Ngô Bích Trâm', name: 'Kẹo Dẻo Kids', fee: 15000, logo: 'toddler-cherry-dress', from: ['Thành phố Cần Thơ', 'Phường Ninh Kiều', '18 Đường Kẹo Bông'],
    about: 'Quần áo, giày dép và đồ chơi cho bé từ sơ sinh đến 6 tuổi.\nVải mềm, không cổ cứng, không khóa kéo sát da.' },
  { key: 'AV', owner: 'shop.amvang', ownerName: 'Vũ Đình Khoa', name: 'Âm Vang Digital', fee: 22000, logo: 'wireless-headphones', from: ['Thành phố Hà Nội', 'Phường Hoàn Kiếm', '3 Phố Loa Đài'],
    about: 'Tai nghe, loa và phụ kiện điện thoại.\nThử máy trước khi gửi. Lỗi do nhà sản xuất: đổi mới trong 7 ngày.' },
  { key: 'BM', owner: 'shop.bepman', ownerName: 'Hồ Thị Mận', name: 'Bếp Nhà Mận', fee: 20000, logo: 'beautiful-kitchen-utensils-in-bright-wooden-kitchen', from: ['Tỉnh Lâm Đồng', 'Phường Xuân Hương - Đà Lạt', '41 Dốc Thông Reo'],
    about: 'Đồ bếp nhỏ mà có võ, chủ Shop dùng thử rồi mới bán.\nHàng gỗ được lau dầu trước khi gửi.' },
  { key: 'UT', owner: 'shop.tuicout', ownerName: 'Bùi Út Hiền', name: 'Tiệm Túi Cô Út', fee: 20000, logo: 'light-pink-purse', from: ['Thành phố Hồ Chí Minh', 'Phường Phú Lợi', '66 Hẻm Cúc Áo'],
    about: 'Túi xách, kính, đồng hồ và trang sức xinh xinh.\nTặng túi vải đựng cho mọi đơn. Bảo hành khóa kéo 3 tháng.' },
  { key: 'VH', owner: 'shop.vuonhuong', ownerName: 'Mai Diễm Quỳnh', name: 'Vườn Hương Handmade', fee: 18000, logo: 'mini-soy-candle', from: ['Tỉnh Khánh Hòa', 'Phường Nha Trang', '12 Đường Gió Biển'],
    about: 'Nến, đồ tắm và dụng cụ làm đẹp làm thủ công theo mẻ nhỏ.\nNgày sản xuất ghi trên từng hộp.' },
  // Hai Shop cho trường hợp đặc biệt: tạm nghỉ và bị khóa.
  { key: 'PC', owner: 'shop.phimcu', ownerName: 'Lâm Nhật Phong', name: 'Phim Cũ Ảnh Mới', fee: 35000, logo: 'vintage-film-camera-on-grey-background', from: ['Thành phố Hải Phòng', 'Phường Trần Hưng Đạo', '7 Đường Phim Nhựa'], paused: 'Shop về quê ăn Tết sớm, đơn mới nhận lại từ ngày mở cửa.',
    about: 'Máy ảnh phim đã qua sử dụng, kiểm tra và lau chùi trước khi bán.' },
  { key: 'GS', owner: 'shop.giasoc', ownerName: 'Tạ Văn Lộc', name: 'Hàng Hiệu Giá Sốc 24h', fee: 0, logo: 'red-purse-with-gold-chain', from: ['Tỉnh Nghệ An', 'Phường Thành Vinh', '1 Đường Chợ Trời'], locked: 'Nhiều người mua báo hàng không đúng mô tả, Shop không phản hồi trong 7 ngày.',
    about: 'Hàng hiệu xả kho giá sốc.' },
];

// s Shop · t loại · n tên · p giá · c màu→ảnh · z cỡ · o phân loại [tên, giá] · i ảnh · d mô tả · m chất liệu · q quy cách · k bảo quản
// hot 1-5: mức bán chạy · stock: tồn đặc biệt · status/hide: trạng thái đặc biệt
const products = [
  // An Nhiên Studio
  { s: 'AN', t: 'ao_nam', hot: 5, n: 'Áo Thun Cổ Tròn Nam Nữ Cotton 100% Form Suông, Áo Phông Trơn 5 Màu Mặc Nhóm', p: 129000, c: { 'Xanh dương': 'blue-t-shirt', 'Xanh lá': 'green-t-shirt', 'Xám': 'grey-t-shirt', 'Tím': 'purple-t-shirt', 'Đỏ': 'red-t-shirt' }, z: LETTER, d: 'Mẫu áo bán đều nhất của Shop từ ngày mở tiệm. Vải cotton 100% dày vừa, không lộ áo trong, giặt nhiều lần cổ áo vẫn nằm phẳng. Form suông nên nam nữ mặc chung được, mua cả nhóm phối màu rất vui mắt.', m: 'Cotton 100%, 180 gsm', q: 'S: 45-52 kg\nM: 53-60 kg\nL: 61-68 kg\nXL: 69-78 kg', k: 'Giặt máy nước lạnh, lộn trái. Màu đỏ và tím giặt riêng lần đầu.' },
  { s: 'AN', t: 'ao_nam', hot: 4, n: 'Áo Thun Nam Cổ Tim Trắng Ôm Nhẹ, Vải Cotton Co Giãn 4 Chiều', p: 139000, c: { 'Trắng': 'white-tshirt-template' }, z: LETTER, d: 'Cổ tim vừa phải, không quá sâu. Mặc một mình hoặc lót trong sơ mi đều gọn.', m: '95% cotton, 5% spandex', q: 'Người mẫu 1m82, 74 kg, mặc cỡ L', k: 'Không dùng thuốc tẩy có clo.' },
  { s: 'AN', t: 'ao_nam', hot: 3, n: 'Áo Thun Nam Form Rộng Màu Be Vải Dày 250gsm, Tay Lỡ Kiểu Hàn', p: 169000, c: { 'Be': 'simple-beige-mens-shirt' }, z: LETTER, d: 'Vải dày đứng form, vai trễ nhẹ. Màu be hơi ngả kem, dưới nắng nhìn sáng hơn ảnh một chút.', m: 'Cotton 2 chiều 250 gsm', q: 'Dài áo 70-76 cm, rộng vai 50-56 cm', k: 'Phơi ngang để áo không bị dài ra.' },
  { s: 'AN', t: 'ao_nam', hot: 3, n: 'Áo Thun Dài Tay Nam Dáng Dài Màu Đen, Giữ Ấm Nhẹ Ngày Se Lạnh', p: 179000, c: { 'Đen': 'long-sleeved-back-shirt' }, z: LETTER, d: 'Tay ôm, thân dài phủ hông. Hợp mặc trong áo khoác hoặc mặc riêng ngày trời se lạnh.', m: 'Cotton pha modal', q: 'Dài áo 74-80 cm', k: 'Giặt lộn trái để giữ màu đen.' },
  { s: 'AN', t: 'ao_nam', hot: 5, n: 'Áo Hoodie Nỉ Bông Nam Nữ Form Rộng Có Mũ, Màu Xám Tiêu Dễ Phối', p: 289000, c: { 'Xám tiêu': 'close-up-grey-marl-hoodie' }, z: LETTER, d: 'Nỉ bông mặt trong chải mềm, mũ hai lớp đứng dáng. Mặc đủ ấm cho mùa đông miền Trung, ra Bắc thì khoác thêm áo ngoài.', m: 'Nỉ bông 320 gsm', q: 'Form rộng, muốn vừa người thì giảm một cỡ', k: 'Giặt túi lưới, không sấy nóng.' },
  { s: 'AN', t: 'ao_nam', hot: 4, n: 'Áo Sơ Mi Caro Đỏ Đen Dài Tay, Vải Flannel Mềm Khoác Ngoài Cực Dễ Phối', p: 249000, c: { 'Đỏ đen': 'red-plaid-shirt' }, z: LETTER, d: 'Caro to, màu đỏ trầm không bị chói. Cài nút thành sơ mi, mở nút thành áo khoác mỏng.', m: 'Flannel cotton', q: 'Dài áo 73-79 cm', k: 'Giặt riêng lần đầu, có thể ra màu nhẹ.' },
  { s: 'AN', t: 'ao_nam', hot: 3, n: 'Áo Khoác Gió Nam 2 Lớp Xanh Navy, Cổ Đứng Khóa Kéo, Đi Mưa Phùn', p: 359000, c: { 'Xanh navy': 'navy-blue-zip-up-jacket' }, z: LETTER, d: 'Hai lớp, lớp ngoài trượt nước mưa phùn, lớp trong lưới thoáng. Không dùng thay áo mưa.', m: 'Polyester, lót lưới', q: 'Hai túi ngoài có khóa, một túi trong', k: 'Giặt nhẹ, không ủi trực tiếp.' },
  { s: 'AN', t: 'ao_nam', hot: 4, n: 'Áo Khoác Jean Nam Cổ Bẻ Wash Xanh Đậm, Dày Dặn Đứng Form', p: 429000, c: { 'Xanh đậm': 'man-unbuttoning-jean-jacket' }, z: ['M', 'L', 'XL'], d: 'Jean 12 oz, chỉ cam nổi, nút đồng. Mới mặc hơi cứng, vài lần giặt là mềm theo người. Ghim cài trong ảnh không kèm theo áo.', m: 'Denim cotton 12 oz', q: 'M: dưới 62 kg\nL: 62-70 kg\nXL: 71-80 kg', k: 'Hạn chế giặt, lộn trái khi giặt.' },
  { s: 'AN', t: 'ao_nam', hot: 2, n: 'Áo Khoác Dáng Dài Nam Màu Be, Cổ Ve Lật Phong Cách Tối Giản', p: 689000, c: { 'Be': 'man-poses-in-light-colored-overcoat' }, z: ['M', 'L', 'XL'], stock: 6, d: 'Dáng dài qua hông, vai thả tự nhiên. May ít, hết cỡ là phải chờ đợt sau.', m: 'Dạ pha, lót lụa', q: 'Dài áo 92-96 cm', k: 'Giặt khô.' },
  { s: 'AN', t: 'quan_nam', hot: 4, n: 'Quần Jean Nam Ống Đứng Xanh Bạc, Co Giãn Nhẹ Ngồi Làm Thoải Mái', p: 319000, c: { 'Xanh bạc': 'mens-fashion-stonewash-jeans-and-boots' }, z: ['29', '30', '31', '32'], d: 'Ống đứng, không bó đùi. Vải có 2% co giãn nên chạy xe, ngồi lâu đều ổn. Giá chỉ gồm quần.', m: '98% cotton, 2% spandex', q: 'Eo 74 / 77 / 80 / 83 cm', k: 'Giặt lộn trái, phơi chỗ mát.' },
  { s: 'AN', t: 'quan_nam', hot: 3, n: 'Quần Short Đi Biển Nam Xanh Ngọc Mau Khô, Có Lót Lưới', p: 119000, c: { 'Xanh ngọc': 'swim-shorts' }, z: ['M', 'L', 'XL'], stock: { M: 0, L: 3 }, d: 'Vải dù nhẹ, giũ vài cái là ráo nước. Lưng thun có dây rút.', m: 'Polyester mau khô', q: 'Dài quần 40 cm', k: 'Xả nước ngọt sau khi tắm biển.' },
  { s: 'AN', t: 'ao_nam', hot: 0, status: 'DRAFT', n: 'Áo Polo Phối Bo Cổ (đang hoàn thiện ảnh)', p: 189000, c: { 'Trắng': 'rack-of-blank-tshirts' }, z: ['M', 'L'], d: 'Bản nháp, chờ ảnh chụp thật.', m: 'Cotton cá sấu', q: 'M, L', k: 'Giặt máy nhẹ.' },

  // Nàng Thơ Boutique
  { s: 'NT', t: 'ao_nu', hot: 4, n: 'Áo Thun Nữ Trắng Viền Cổ Phối Màu, Có Túi Ngực, Form Vừa', p: 135000, c: { 'Trắng': 'white-tee-with-pocket' }, z: ['S', 'M', 'L'], d: 'Viền cổ xanh navy, tay phối đỏ vàng. Đi học, đi chơi đều hợp.', m: 'Cotton 100%', q: 'S: ngực 82\nM: ngực 86\nL: ngực 90 cm', k: 'Giặt chung đồ sáng màu.' },
  { s: 'NT', t: 'ao_nu', hot: 5, n: 'Áo Thun Nữ Kẻ Ngang Đen Trắng Tay Ngắn, Mặc Là Đẹp Không Cần Nghĩ', p: 125000, c: { 'Đen trắng': 'striped-t-shirt' }, z: ['S', 'M', 'L'], d: 'Kẻ đều, thân áo hơi suông che bụng khéo. Phối quần jean hay chân váy đều được.', m: 'Cotton pha', q: 'Dài áo 58-62 cm', k: 'Phơi lộn trái.' },
  { s: 'NT', t: 'dam', hot: 5, n: 'Đầm Hai Dây Chấm Bi Bèo Ngực Dáng Suông, Váy Đi Biển Mát Rượi', p: 259000, c: { 'Xanh navy': 'navy-and-white-dress', 'Trắng': 'polka-dot-summer-dress' }, extra: ['strappy-dress-in-blue', 'white-summer-dress'], z: ['S', 'M', 'L'], d: 'Dây áo chỉnh được độ dài, bèo ngực che khéo. Màu trắng có lót, không lo lộ.', m: 'Voan lụa, lót cotton', q: 'S: 40-46 kg\nM: 47-52 kg\nL: 53-58 kg', k: 'Giặt tay hoặc túi lưới.' },
  { s: 'NT', t: 'dam', hot: 3, n: 'Đầm Trễ Vai Xanh Lá Thắt Eo Bèo Nhún, Đi Tiệc Cưới Nổi Bật', p: 389000, c: { 'Xanh lá': 'off-shoulder-green-dress' }, z: ['S', 'M', 'L'], d: 'Bèo trễ vai có thun giữ, nhảy cũng không tuột. Dây thắt eo rời.', m: 'Satin', q: 'Dài váy 85 cm', k: 'Ủi hơi nước mặt trái.' },
  { s: 'NT', t: 'dam', hot: 3, n: 'Đầm Ôm Lệch Vai Màu Đỏ, Váy Dự Tiệc Tôn Dáng', p: 420000, c: { 'Đỏ': 'off-shoulder-red-cocktail-dress' }, z: ['S', 'M', 'L'], stock: { S: 1, M: 0 }, d: 'Vải co giãn dày, ôm nhưng không lộ đường may đồ trong.', m: 'Umi Hàn', q: 'Dài váy 92 cm, xẻ sau 12 cm', k: 'Giặt tay.' },
  { s: 'NT', t: 'dam', hot: 2, n: 'Đầm Sequin Đen Hai Dây Lấp Lánh, Váy Tiệc Cuối Năm', p: 545000, c: { 'Đen': 'shiny-black-cocktail-dress' }, z: ['S', 'M'], stock: 4, d: 'Sequin to, may lót toàn thân nên không cấn da.', m: 'Lưới đính sequin, lót thun', q: 'Dài váy 80 cm', k: 'Lau bằng khăn ẩm, không giặt máy.' },
  { s: 'NT', t: 'dam', hot: 4, n: 'Váy Boho Họa Tiết Xanh Trắng Tay Lỡ Viền Ren, Che Bắp Tay', p: 335000, c: { 'Xanh trắng': 'womens-boho-dress' }, z: ['S', 'M', 'L'], d: 'Dáng suông có dây rút eo, viền ren ở tay và gấu. Mặc đi biển hay đi cà phê đều hợp.', m: 'Rayon mềm', q: 'Dài váy 88 cm', k: 'Giặt nhẹ, không vắt mạnh.' },
  { s: 'NT', t: 'dam', hot: 3, n: 'Đầm Hoa Nhí Nền Xanh Đen Hai Dây Vai Bản To, Nhún Ngực', p: 279000, c: { 'Xanh đen': 'floral-sun-dress' }, z: ['S', 'M', 'L'], d: 'Hoa nhí in chìm, nhìn gần mới thấy hết màu. Có hai túi hông.', m: 'Đũi cotton', q: 'Dài váy 90 cm', k: 'Phơi bóng râm.' },
  { s: 'NT', t: 'phu_kien', hot: 3, n: 'Khăn Choàng Cổ Caro Cam Đào Xám, Vải Mềm Không Ngứa', p: 145000, i: ['grey-and-peach-scarf-product'], d: 'Khăn vuông to, gấp chéo quàng cổ hoặc khoác vai trong phòng lạnh.', m: 'Acrylic dệt mềm', q: '130 × 130 cm', k: 'Giặt tay.' },
  { s: 'NT', t: 'dam', hot: 0, status: 'STOPPED', n: 'Đầm Suông Mẫu Cũ 2025, Ngừng Bán', p: 199000, c: { 'Xanh navy': 'strappy-dress-in-blue' }, z: ['M'], d: 'Mẫu cũ, Shop đã ngừng sản xuất.', m: 'Voan', q: 'M', k: 'Giặt tay.' },

  // Bước Phố
  { s: 'BP', t: 'giay', hot: 5, n: 'Giày Thể Thao Nam Nữ Đen Đế Trắng, Lưới Thoáng Khí Đi Bộ Cả Ngày Êm Chân', p: 459000, c: { 'Đen': 'pair-of-black-and-white-sneakers' }, z: ['36', '37', '38', '39', '40', '41', '42', '43'], d: 'Thân lưới, đế cao su nhẹ. Đôi này nặng khoảng 480 g, đi làm đứng nhiều rất đỡ mỏi.', m: 'Lưới, đế EVA', q: 'Đúng cỡ. Chân bè nên tăng một cỡ', k: 'Lau bằng khăn ẩm, không ngâm nước.' },
  { s: 'BP', t: 'giay', hot: 4, n: 'Giày Vải Xanh Navy Dây Cam Đế Bệt, Phong Cách Trượt Ván', p: 389000, c: { 'Xanh navy': 'pair-of-navy-blue-skate-shoes' }, z: ['38', '39', '40', '41', '42', '43'], stock: { 38: 2, 43: 0 }, d: 'Vải canvas dày, dây cam là điểm nhấn. Tặng thêm một đôi dây trắng.', m: 'Canvas, đế cao su', q: 'Đúng cỡ', k: 'Chà bằng bàn chải mềm.' },
  { s: 'BP', t: 'giay', hot: 3, n: 'Giày Leo Núi Cổ Cao Đế Bám Đá, Chống Trượt Đi Phượt Trekking', p: 890000, c: { 'Nâu đỏ': 'rugged-hiking-boots-stood-on-rocks' }, z: ['39', '40', '41', '42', '43'], d: 'Đế gai sâu, cổ cao giữ mắt cá. Nên đi thử quanh nhà vài hôm trước chuyến dài.', m: 'Da lộn, lưới, đế cao su', q: 'Nên tăng nửa cỡ để mang vớ dày', k: 'Chải khô bùn rồi mới lau.' },
  { s: 'BP', t: 'balo', hot: 4, n: 'Balo Da PU Đen Đựng Laptop 14 Inch, Đi Học Đi Làm Gọn Nhẹ', p: 365000, i: ['casual-black-backpack', 'black-fashion-backpack'], d: 'Một ngăn chính, ngăn chống sốc riêng cho laptop và một túi trước. Chịu được mưa nhỏ.', m: 'Da PU', q: '40 × 28 × 13 cm', k: 'Lau khăn ẩm, tránh nắng gắt.' },
  { s: 'BP', t: 'balo', hot: 3, n: 'Balo Mini Nữ Khóa Vàng, Đeo Hai Kiểu Balo Hoặc Túi Xách', p: 329000, i: ['black-gold-fashion-backpack', 'gold-zipper-on-black-fashion-backpack'], d: 'Khóa kéo mạ vàng, dây đeo tháo được. Vừa ví, điện thoại, sổ nhỏ và bình nước 350 ml.', m: 'Da PU', q: '28 × 24 × 12 cm', k: 'Tránh vật nhọn.' },
  { s: 'BP', t: 'phu_kien', hot: 4, n: 'Nón Lưỡi Trai Màu Vàng Bò, Vải Kaki Dày, Chỉnh Được Vòng Đầu', p: 99000, i: ['tan-colored-hat-on-monochrome-background'], o: [['1 nón', 99000], ['Combo 2 nón', 185000]], d: 'Vành cong nhẹ, đằng sau có khóa chỉnh. Hợp vòng đầu 55-60 cm.', m: 'Kaki cotton', q: 'Vòng đầu 55-60 cm', k: 'Giặt tay, không vắt vành nón.' },

  // Kẹo Dẻo Kids
  { s: 'KD', t: 'do_be', hot: 4, n: 'Quần Jean Trẻ Em Lưng Thun Có Dây Rút, Mềm Cho Bé Vận Động', p: 129000, c: { 'Xanh nhạt': 'childrens-fashion-jeans' }, z: ['80', '90', '100', '110'], d: 'Jean mềm, lưng thun không hằn bụng. Gấu bo nên bé chạy không giẫm.', m: 'Denim cotton mềm', q: '80: 9-11 kg\n90: 11-13 kg\n100: 14-16 kg\n110: 17-19 kg', k: 'Giặt máy nhẹ.' },
  { s: 'KD', t: 'do_be', hot: 4, n: 'Đầm Bé Gái Kẻ Sọc Xanh Trắng Thắt Nơ, Váy Đi Biển Cho Bé', p: 145000, c: { 'Xanh trắng': 'girls-striped-dress' }, z: ['90', '100', '110', '120'], d: 'Vải cotton dày vừa, nơ may liền nên không sợ rớt.', m: 'Cotton', q: 'Theo chiều cao của bé (cm)', k: 'Giặt máy nhẹ.' },
  { s: 'KD', t: 'do_be', hot: 3, n: 'Đầm Bé Gái Sát Nách Họa Tiết Cherry, Vải Mềm Xoay Tròn Là Xòe', p: 139000, c: { 'Xanh đen': 'toddler-cherry-dress' }, z: ['80', '90', '100', '110'], stock: { 80: 1 }, d: 'Cổ tròn không cọ da, chui đầu dễ. Bé nào thích xoay vòng là mê.', m: 'Cotton thun', q: 'Theo chiều cao của bé (cm)', k: 'Giặt lộn trái.' },
  { s: 'KD', t: 'do_be', hot: 2, n: 'Áo Khoác Da Bé Trai Bo Tay, Ngầu Như Phi Công Nhí', p: 265000, c: { 'Đen': 'kids-leather-jacket' }, z: ['100', '110', '120'], d: 'Da PU mềm, lót thun. Bo cổ và tay nên giữ ấm khá tốt.', m: 'Da PU, lót thun', q: 'Theo chiều cao của bé (cm)', k: 'Lau khăn ẩm.' },
  { s: 'KD', t: 'giay_be', hot: 4, n: 'Giày Trẻ Em Phát Sáng Cổ Cao Màu Đỏ, Đèn LED Sạc USB', p: 235000, c: { 'Đỏ': 'red-led-high-top-sneakers' }, z: ['26', '27', '28', '29', '30'], d: 'Đế có đèn đổi màu, sạc một giờ dùng được cả buổi tối. Quai dán, bé tự mang được.', m: 'Da PU, đế cao su', q: 'Dài chân 16-18,5 cm', k: 'Không ngâm nước, tắt đèn trước khi lau.' },
  { s: 'KD', t: 'giay_be', hot: 3, n: 'Giày Tập Đi Cho Bé Hình Trái Tim, Đế Mềm Chống Trượt', p: 89000, c: { 'Trắng kem': 'baby-shoes' }, z: ['19', '20', '21'], d: 'Đế silicon mềm, uốn theo bàn chân. Dành cho bé 8-18 tháng.', m: 'Vải cotton, đế silicon', q: 'Dài 11,5 / 12 / 12,5 cm', k: 'Giặt tay.' },
  { s: 'KD', t: 'do_choi', hot: 2, n: 'Đồ Treo Nôi Hình Nấm Len Handmade, Ru Bé Ngủ Ngon', p: 189000, i: ['handmade-baby-nursery-mobile'], d: 'Móc tay từng cây nấm nhỏ. Treo cách bé ít nhất 40 cm, không để bé với tới.', m: 'Len cotton, thanh gỗ', q: 'Dài 45 cm, khung 25 cm', k: 'Phủi bụi, không giặt máy.' },

  // Âm Vang Digital
  { s: 'AV', t: 'am_thanh', hot: 5, n: 'Tai Nghe Bluetooth Chụp Tai Gập Gọn, Pin 20 Giờ, Đệm Tai Mềm', p: 349000, i: ['wireless-headphones'], o: [['Đen', 349000], ['Đen kèm hộp cứng', 399000]], d: 'Đeo êm, gập lại bỏ balo được. Nghe nhạc liên tục khoảng 20 giờ, có cổng 3,5 mm khi hết pin.', m: 'Nhựa ABS, đệm da PU', q: 'Nặng 210 g, Bluetooth 5.0', k: 'Lau đệm tai bằng khăn khô.' },
  { s: 'AV', t: 'am_thanh', hot: 4, n: 'Tai Nghe Có Dây Chụp Tai Âm Trầm Rõ, Dây 1,5m Cho Laptop Điện Thoại', p: 219000, i: ['black-headphones', 'noise-cancelling-headphones'], d: 'Không cần sạc, cắm là nghe. Hợp học online và làm việc ở nhà.', m: 'Nhựa, đệm mút', q: 'Jack 3,5 mm, dây 1,5 m', k: 'Tránh kéo mạnh dây.' },
  { s: 'AV', t: 'am_thanh', hot: 3, n: 'Tai Nghe Chụp Tai Cách Âm Nghe Trên Tàu Xe, Khung Thép Bền', p: 429000, i: ['headphones-over-ear'], d: 'Đệm tai ôm kín giúp bớt ồn khi đi tàu xe. Đây là cách âm bằng đệm, không phải chống ồn chủ động.', m: 'Khung thép, đệm da PU', q: 'Nặng 260 g', k: 'Treo khi không dùng.' },
  { s: 'AV', t: 'am_thanh', hot: 4, n: 'Tai Nghe Bluetooth Thể Thao Có Móc Tai, Chạy Bộ Không Rơi, Chống Mồ Hôi', p: 189000, i: ['red-bluetooth-earbuds', 'sport-headphones'], d: 'Móc tai giữ chặt, nút bấm trên dây để đổi bài và nghe gọi. Chống mồ hôi, không dùng khi bơi.', m: 'Silicon, nhựa ABS', q: 'Pin 6 giờ, 3 cỡ nút tai', k: 'Lau khô sau khi tập.' },
  { s: 'AV', t: 'am_thanh', hot: 3, n: 'Micro Thu Âm Để Bàn Có Giá Chống Rung, Livestream Học Online', p: 690000, i: ['black-microphone-against-orange-photo'], o: [['Chỉ micro', 690000], ['Kèm tay đỡ', 850000]], stock: 9, d: 'Cắm USB là nhận, thu giọng rõ trong phòng nhỏ. Giá chống rung kèm sẵn.', m: 'Kim loại', q: 'USB, dây 2 m', k: 'Phủ bụi khi không dùng.' },
  { s: 'AV', t: 'am_thanh', hot: 4, n: 'Loa Bluetooth Mini Màu Vàng Bỏ Túi, Nhỏ Mà To, Có Dây Treo', p: 159000, i: ['yellow-portable-speaker'], d: 'To bằng quả quýt, treo balo đi chơi. Âm đủ nghe cho nhóm 4-5 người ngồi gần.', m: 'Nhựa, lưới thép', q: 'Pin 5 giờ, nặng 120 g', k: 'Tránh nước.' },
  { s: 'AV', t: 'dien_tu', hot: 4, n: 'Vòng Đeo Tay Thông Minh Đếm Bước, Theo Dõi Giấc Ngủ, Pin 10 Ngày', p: 279000, i: ['black-mi-band-smartwatch'], d: 'Đếm bước, báo cuộc gọi, hẹn giờ. Số đo nhịp tim chỉ để tham khảo, không thay thiết bị y tế.', m: 'Silicon', q: 'Vòng tay 15-21 cm', k: 'Lau khô sau khi rửa tay.' },
  { s: 'AV', t: 'dien_tu', hot: 5, n: 'Cáp Sạc Bọc Dù Trắng Dài 1m, Bền Gấp Đôi Dây Thường', p: 59000, i: ['white-braided-iphone-cable'], o: [['1 sợi', 59000], ['Combo 2 sợi', 109000], ['Combo 3 sợi', 149000]], d: 'Bọc dù chống gãy cổ dây. Dùng cho cổng Lightning, sạc và chép dữ liệu.', m: 'Dây bọc dù, đầu nhôm', q: 'Dài 1 m, tối đa 2,4 A', k: 'Cuộn lỏng tay.' },
  { s: 'AV', t: 'dien_tu', hot: 5, n: 'Củ Sạc Nhanh Trắng Chân Tròn 20W, Nhỏ Gọn Không Nóng Máy', p: 119000, i: ['white-phone-charger-on-yellow'], d: 'Củ sạc 20W chân tròn dùng ngay ở Việt Nam. Cáp bán riêng.', m: 'Nhựa chống cháy', q: 'Vào 100-240V, ra 20W', k: 'Không dùng khi tay ướt.' },
  { s: 'AV', t: 'dien_tu', hot: 4, n: 'Ốp Điện Thoại Họa Tiết Hoa Lá Nhiệt Đới, Viền Dẻo Chống Sốc', p: 49000, i: ['floral-iphone-cases'], o: [['Hoa xanh', 49000], ['Lá nhiệt đới', 49000], ['Hoa đỏ', 49000], ['Combo 3 mẫu', 129000]], d: 'In hai mặt không bong. Nhắn Shop dòng máy trước khi đặt.', m: 'TPU dẻo', q: 'Nhiều dòng máy', k: 'Lau cồn nhẹ.' },

  // Bếp Nhà Mận
  { s: 'BM', t: 'ban_an', hot: 3, n: 'Ấm Trà Đất Nung Dáng Vuông Nắp Gài, Giữ Nóng Lâu', p: 320000, i: ['a-close-up-view-of-a-geometric-teapot'], stock: 5, d: 'Đất nung mịn, dáng vuông lạ mắt. Dung tích vừa hai người uống.', m: 'Đất nung', q: '350 ml', k: 'Tráng nước sôi, không dùng xà phòng.' },
  { s: 'BM', t: 'bep', hot: 4, n: 'Bộ Dụng Cụ Nấu Ăn Cán Gỗ Treo Tường, Kèm Thanh Treo Và Móc', p: 275000, i: ['beautiful-kitchen-utensils-in-bright-wooden-kitchen'], o: [['Bộ 5 món', 275000], ['Bộ 8 món', 395000]], d: 'Cán gỗ cầm chắc, thanh treo bắt vít hoặc dán. Bếp nhỏ gọn hẳn ra.', m: 'Gỗ sồi, inox', q: 'Thanh treo 50 cm', k: 'Rửa tay, lau khô ngay.' },
  { s: 'BM', t: 'bep', hot: 4, n: 'Thớt Gỗ Dày Nguyên Khối Kèm Dao Bếp, Thái Rau Củ Êm Tay', p: 239000, i: ['cutting-board-with-veg'], o: [['Thớt', 159000], ['Thớt + dao', 239000]], d: 'Thớt dày 2,5 cm, không cong. Dao bén vừa phải, có bao đựng.', m: 'Gỗ keo, thép không gỉ', q: '35 × 24 × 2,5 cm', k: 'Lau dầu ăn mỗi tháng một lần.' },
  { s: 'BM', t: 'bep', hot: 5, n: 'Dụng Cụ Bào Tỏi Gừng Mini Có Lò Xo, Không Ám Mùi Tay', p: 39000, i: ['garlic-grater-kitchen-tool'], o: [['1 cái', 39000], ['Combo 2 cái', 72000]], d: 'Bấm một cái là tỏi nhuyễn. Tháo ra rửa được.', m: 'Nhựa ABS, inox', q: '18 × 6 cm', k: 'Rửa ngay sau khi dùng.' },
  { s: 'BM', t: 'bep', hot: 3, n: 'Dụng Cụ Kẹp Thái Cà Chua, Thái Lát Đều Tăm Tắp', p: 45000, i: ['kitchen-tools-for-vegetables', 'vegetable-slicer-in-kitchen'], d: 'Kẹp giữ rau củ, luồn dao qua khe là ra lát đều. Giữ ngón tay xa lưỡi dao.', m: 'Inox', q: '12 × 8 cm', k: 'Rửa máy được.' },
  { s: 'BM', t: 'bep', hot: 4, n: 'Tô Gỗ Trộn Salad Lòng Sâu, Gỗ Tự Nhiên Mỗi Chiếc Một Vân', p: 210000, i: ['knife-scraped-kale-into-wooden-bowl'], o: [['Đường kính 20 cm', 165000], ['Đường kính 25 cm', 210000]], d: 'Vân gỗ mỗi tô mỗi khác nên hàng nhận được có thể không giống hệt ảnh.', m: 'Gỗ nhãn', q: '20 hoặc 25 cm', k: 'Không ngâm nước.' },
  { s: 'BM', t: 'ban_an', hot: 4, n: 'Ly Sứ Xanh Bạc Hà 350ml Dày Dặn, Uống Cà Phê Sáng', p: 79000, i: ['mint-green-mug-full-of-black-coffee-on-top-of-books'], o: [['1 ly', 79000], ['Cặp 2 ly', 149000]], d: 'Men bóng, thành dày giữ nóng. Dùng được lò vi sóng.', m: 'Sứ', q: '350 ml', k: 'Rửa máy được.' },
  { s: 'BM', t: 'ban_an', hot: 3, n: 'Bình Pha Cà Phê Kiểu Pháp Có Lưới Lọc Inox, Pha Trà Cũng Ngon', p: 185000, i: ['mug-of-coffee-and-a-french-press-on-a-window-sill'], o: [['350 ml', 185000], ['600 ml', 235000]], d: 'Bỏ bột, chế nước sôi, đợi 4 phút rồi ép. Lưới lọc thay được.', m: 'Thủy tinh chịu nhiệt, inox', q: '350 hoặc 600 ml', k: 'Tránh sốc nhiệt.' },
  { s: 'BM', t: 'bep', hot: 5, n: 'Dao Múc Dưa Hấu Inox Cắt Khối Vuông, Vừa Cắt Vừa Gắp', p: 35000, i: ['watermelon-scooper'], d: 'Đẩy một đường là ra miếng vuông. Trẻ con thích phụ bếp vì vui.', m: 'Inox 304', q: 'Dài 22 cm', k: 'Rửa máy được.' },
  { s: 'BM', t: 'ban_an', hot: 3, n: 'Chén Chấm Sứ Trắng Miệng Rộng, Đựng Nước Mắm Tương Ớt', p: 25000, i: ['white-bowl-surrounded-by-herbs-chilis-and-lime-slices'], o: [['1 chén', 25000], ['Bộ 4 chén', 89000]], d: 'Nhỏ gọn, xếp chồng được. Rau và gia vị chỉ để chụp ảnh.', m: 'Sứ', q: 'Miệng 10 cm', k: 'Rửa máy được.' },
  { s: 'BM', t: 'ban_an', hot: 2, n: 'Giỏ Mây Đi Picnic Có Quai, Lót Vải Caro Đỏ', p: 345000, i: ['wicker-picnic-basket-with-stemless-wine-glasses'], stock: 7, d: 'Mây đan tay, quai gỗ chắc. Vừa đồ ăn cho 3-4 người. Kính và ly trong ảnh không kèm.', m: 'Mây, vải cotton', q: '40 × 30 × 22 cm', k: 'Để nơi khô thoáng.' },

  // Mây Xanh Living
  { s: 'MX', t: 'trang_tri', hot: 4, n: 'Vỏ Gối Tựa Vàng Mù Tạt 45x45, Vải Thô Mềm Có Khóa Ẩn', p: 69000, i: ['yellow-pillow-bedside-table'], o: [['Chỉ vỏ gối', 69000], ['Vỏ + ruột gối', 119000]], d: 'Một điểm vàng làm sáng cả góc sofa. Khóa kéo giấu trong đường may.', m: 'Vải thô cotton', q: '45 × 45 cm', k: 'Giặt máy nhẹ.' },
  { s: 'MX', t: 'trang_tri', hot: 3, n: 'Chăn Đắp Sofa Dệt Len Màu Kem Tua Rua, Ấm Vừa Phòng Máy Lạnh', p: 295000, i: ['blush-coloured-couch-with-blankets'], d: 'Dệt mềm, có tua hai đầu. Phủ sofa hay đắp chân đều đẹp. Ghế không kèm theo.', m: 'Len acrylic', q: '130 × 170 cm', k: 'Giặt túi lưới.' },
  { s: 'MX', t: 'trang_tri', hot: 4, n: 'Đèn Ngủ Để Bàn Khung Đồng Kiểu Hàn, Ánh Sáng Vàng Dịu', p: 265000, i: ['copper-light-in-bedroom'], d: 'Bóng vàng 3000K, có công tắc trên dây. Tặng kèm một bóng.', m: 'Kim loại sơn đồng', q: 'Cao 42 cm, đui E27', k: 'Tắt điện trước khi lau.' },
  { s: 'MX', t: 'trang_tri', hot: 3, n: 'Bình Thủy Tinh Cắm Cành Dáng Cao, Decor Tối Giản', p: 135000, i: ['flower-buds-on-a-branch-sit-in-a-jug-of-water'], d: 'Miệng nhỏ giữ cành đứng. Cắm một cành khô cũng đủ đẹp.', m: 'Thủy tinh', q: 'Cao 25 cm', k: 'Thay nước 2 ngày một lần.' },
  { s: 'MX', t: 'trang_tri', hot: 5, n: 'Cây Lưỡi Hổ Chậu Sứ Trắng Để Phòng Khách, Dễ Sống Ít Tưới', p: 175000, i: ['house-plant-in-white-pot'], o: [['Cây nhỏ 30 cm', 175000], ['Cây lớn 60 cm', 320000]], d: 'Tuần tưới một lần là đủ. Đi xa hơi rũ, để chỗ mát vài hôm là khỏe lại.', m: 'Cây thật, chậu sứ', q: 'Chậu 16 hoặc 22 cm', k: 'Tránh nắng gắt, không tưới đẫm.' },
  { s: 'MX', t: 'trang_tri', hot: 3, n: 'Bộ Trang Trí Kệ: Lồng Nến Hình Học Và Chậu Cây Mini', p: 199000, i: ['plants-and-table-decorations'], o: [['Lồng nến', 119000], ['Trọn bộ', 199000]], d: 'Khung sắt sơn đồng, chậu đất nung. Quả địa cầu trong ảnh không kèm.', m: 'Sắt sơn, đất nung', q: 'Lồng cao 18 cm', k: 'Lau khô.' },
  { s: 'MX', t: 'noi_that', hot: 3, n: 'Kệ Gỗ Chữ A Để Cây 4 Tầng Gấp Gọn, Ban Công Phòng Khách', p: 485000, i: ['ladder-plant-shelf'], stock: 8, d: 'Mở ra là dùng, không cần bắt vít. Mỗi tầng chịu khoảng 8 kg.', m: 'Gỗ thông', q: '60 × 40 × 120 cm', k: 'Tránh mưa trực tiếp.' },
  { s: 'MX', t: 'noi_that', hot: 1, n: 'Ghế Sofa Băng Bọc Nỉ Xám Xanh 2m2, Nút Rút Cổ Điển', p: 7900000, i: ['large-grey-sofa-by-brick-wall'], stock: 2, d: 'Khung gỗ tràm, nệm mút dày. Hàng cồng kềnh nên giao trong 5-7 ngày, Shop gọi trước khi giao.', m: 'Gỗ tràm, nỉ', q: '220 × 85 × 78 cm', k: 'Hút bụi mỗi tuần.' },
  { s: 'MX', t: 'noi_that', hot: 2, n: 'Ghế Ban Công Gấp Gọn Nan Gỗ, Ngồi Cà Phê Ngắm Phố', p: 420000, i: ['patio-chair-on-balcony'], d: 'Khung sắt sơn tĩnh điện, nan gỗ. Gấp lại dày 8 cm. Nệm ngồi bán riêng.', m: 'Sắt, gỗ', q: '40 × 45 × 80 cm', k: 'Che mưa.' },
  { s: 'MX', t: 'noi_that', hot: 2, n: 'Bàn Đầu Giường Gỗ Tròn 2 Tầng, Để Đèn Để Sách', p: 560000, i: ['teak-headboard-table'], stock: 0, d: 'Mặt tròn, có tầng dưới để sách. Lắp bốn con vít là xong.', m: 'Gỗ cao su', q: 'Mặt 45 cm, cao 52 cm', k: 'Lau khăn ẩm.' },
  { s: 'MX', t: 'noi_that', hot: 1, n: 'Bộ Bàn Trà Đôi Và Ghế Gỗ Tay Cong Kiểu Bắc Âu', p: 3450000, i: ['bare-stony-room-with-two-wooden-benches-and-coffee-tables'], stock: 3, d: 'Gồm hai ghế và một bàn nhỏ. Màu gỗ đậm, hợp phòng nhiều ánh sáng.', m: 'Gỗ tần bì', q: 'Ghế 60 × 58 × 74 cm', k: 'Lau khô, tránh nước.' },
  { s: 'MX', t: 'van_phong', hot: 5, n: 'Đèn Bàn Học Tay Gỗ Chụp Kim Loại Xoay Được, Chống Chói', p: 329000, i: ['silver-lamp-on-a-white-table-next-to-books'], d: 'Tay gỗ gập nhiều góc, đế nặng không đổ. Bóng tặng kèm ánh sáng trung tính.', m: 'Gỗ, kim loại', q: 'Cao tối đa 55 cm, đui E27', k: 'Để nguội rồi mới lau.' },
  { s: 'MX', t: 'van_phong', hot: 4, n: 'Sổ Tay Lò Xo Bìa Hồng Vẽ Nét, Ruột Chấm 120 Trang', p: 55000, i: ['flatlay-of-a-notebook-with-pen-and-cellphone'], o: [['1 quyển', 55000], ['Bộ 3 quyển', 149000]], d: 'Giấy 100 gsm viết bút mực không lem. Mở phẳng 180 độ.', m: 'Giấy 100 gsm', q: 'A5, 120 trang', k: 'Tránh ẩm.' },
  { s: 'MX', t: 'van_phong', hot: 3, n: 'Sổ Kế Hoạch Tuần Kèm 2 Bút Dạ Quang, Ghi Chú Công Việc', p: 89000, i: ['notebook-and-coffee'], d: 'Mỗi tuần hai trang, có ô việc cần làm. Có dây đánh dấu trang.', m: 'Bìa cứng, giấy 80 gsm', q: 'A5, 160 trang', k: 'Tránh ẩm.' },
  { s: 'MX', t: 'van_phong', hot: 4, n: 'Khay Gỗ Để Bàn Đựng Tai Nghe Đồng Hồ Chìa Khóa', p: 149000, i: ['a-laptop-with-potted-plants-and-wooden-tray'], d: 'Khay nhỏ gom đồ lặt vặt, về nhà bỏ vào là khỏi tìm. Đồ trong khay chỉ để chụp ảnh.', m: 'Gỗ óc chó', q: '22 × 14 × 2 cm', k: 'Lau dầu khi khô.' },
  { s: 'MX', t: 'van_phong', hot: 3, n: 'Bút Chì Gỗ Đen Thân Lục Giác 2B, Hộp 12 Cây', p: 42000, i: ['hand-holding-black-pencil-on-red-background'], d: 'Ruột mềm, vẽ phác hay ghi chép đều êm. Gỗ dễ gọt.', m: 'Gỗ, than chì 2B', q: 'Hộp 12 cây', k: 'Tránh rơi gãy ruột.' },
  { s: 'MX', t: 'van_phong', hot: 0, hide: 'Ảnh có sản phẩm của thương hiệu khác, tiêu đề dễ gây hiểu nhầm.', n: 'Trọn Bộ Góc Làm Việc Giá Rẻ Bất Ngờ', p: 990000, i: ['tablet-coffee'], d: 'Bộ sổ và phụ kiện để bàn.', m: 'Nhiều chất liệu', q: 'Trọn bộ', k: 'Lau khô.' },

  // Tiệm Túi Cô Út
  { s: 'UT', t: 'tui', hot: 4, n: 'Túi Tote Nữ Da Mềm Màu Đen Đeo Vai, Đựng Vừa A4 Và Laptop', p: 399000, i: ['black-over-the-shoulder-bag'], d: 'Rộng rãi, có ngăn khóa trong. Đi làm đựng hết đồ lỉnh kỉnh.', m: 'Da PU mềm', q: '38 × 28 × 12 cm', k: 'Nhồi giấy khi cất.' },
  { s: 'UT', t: 'tui', hot: 3, n: 'Túi Đeo Chéo Nữ Màu Nâu Mận Khóa Vuông, Cứng Cáp', p: 289000, i: ['brown-purse-with-black-detail'], d: 'Form hộp đứng dáng, khóa nam châm. Dây chỉnh được từ 90 đến 120 cm.', m: 'Da PU vân', q: '22 × 17 × 9 cm', k: 'Lau khăn khô.' },
  { s: 'UT', t: 'tui', hot: 3, n: 'Túi Đeo Chéo Da Màu Bò Nắp Bầu, Phong Cách Cổ Điển', p: 315000, i: ['brown-purse-with-shoulder-strap'], d: 'Màu da bò lên màu đẹp dần theo thời gian. Ngăn chính và một túi khóa sau.', m: 'Da PU', q: '27 × 19 × 7 cm', k: 'Tránh mưa.' },
  { s: 'UT', t: 'tui', hot: 2, n: 'Túi Da Đeo Chéo Hai Khóa Gài Kiểu Túi Máy Ảnh, Nam Nữ Đều Hợp', p: 659000, i: ['leather-handbag-on-bed'], stock: 4, d: 'Da dày, khóa gài kim loại. Đựng vừa máy ảnh nhỏ và một ống kính.', m: 'Da bò', q: '28 × 20 × 12 cm', k: 'Bôi sáp da 3 tháng một lần.' },
  { s: 'UT', t: 'tui', hot: 4, n: 'Túi Tròn Hình Lát Chanh Vàng Siêu Cưng, Quà Tặng Bạn Gái', p: 165000, i: ['lemon-purse'], d: 'Đi đâu cũng được hỏi mua ở đâu. Vừa điện thoại, son và ví nhỏ.', m: 'Da PU', q: 'Đường kính 19 cm', k: 'Lau khăn ẩm.' },
  { s: 'UT', t: 'tui', hot: 4, n: 'Túi Đeo Chéo Mini Màu Hồng Nắp Lượn Sóng, Có Tua Rua', p: 195000, i: ['light-pink-purse'], d: 'Hồng phấn nhẹ, không bị sến. Tua rua tháo ra được.', m: 'Da PU nhung', q: '18 × 14 × 6 cm', k: 'Tránh dây màu từ quần jean.' },
  { s: 'UT', t: 'tui', hot: 5, n: 'Túi Xách Nữ Công Sở Xanh Pastel Đeo Vai, Đựng Vừa Laptop 13 Inch', p: 449000, i: ['modern-blue-handbag'], d: 'Xanh nhạt rất tôn đồ trắng đen. Đế có bốn nút chống trầy.', m: 'Da PU cao cấp', q: '34 × 27 × 13 cm', k: 'Bọc túi vải khi cất.' },
  { s: 'UT', t: 'tui', hot: 3, n: 'Túi Hộp Mini Đỏ Dây Xích Vàng, Đi Tiệc Nổi Bật', p: 235000, i: ['red-purse-with-gold-chain'], d: 'Dây xích dày, không cấn vai. Vừa điện thoại 6,7 inch.', m: 'Da PU bóng', q: '19 × 13 × 7 cm', k: 'Tránh nước hoa.' },
  { s: 'UT', t: 'phu_kien', hot: 4, n: 'Kính Mát Nữ Gọng Vuông Màu Hồng Kem, Che Nắng Đi Biển', p: 119000, i: ['bold-white-framed-sunglasses-on-white-background'], d: 'Gọng to che nửa mặt. Kèm hộp và khăn lau.', m: 'Nhựa, tròng PC', q: 'Ngang gọng 14,2 cm', k: 'Rửa nước, lau khăn mềm.' },
  { s: 'UT', t: 'phu_kien', hot: 3, n: 'Kính Mát Phi Công Gọng Kim Loại Bạc, Nam Nữ Đeo Đều Đẹp', p: 149000, i: ['pair-of-silver-framed-sunglasses-on-a-stone-surface'], d: 'Gọng mảnh nhẹ, đệm mũi chỉnh được.', m: 'Hợp kim, tròng PC', q: 'Ngang gọng 14 cm', k: 'Cất trong hộp.' },
  { s: 'UT', t: 'trang_suc', hot: 4, n: 'Vòng Tay Boho Tua Rua Vỏ Ốc, Quà Đi Biển', p: 69000, i: ['boho-bangle-bracelet'], d: 'Vòng mở chỉnh được theo cổ tay, tua chỉ màu hồng đất.', m: 'Hợp kim mạ, vỏ ốc', q: 'Cổ tay 14-18 cm', k: 'Tháo khi tắm.' },
  { s: 'UT', t: 'trang_suc', hot: 4, n: 'Bông Tai Voi Con Mạ Vàng Nhỏ Xinh, Không Gỉ', p: 79000, i: ['elephant-earrings'], d: 'Bé bằng hạt đậu, đeo cả ngày quên luôn. Chốt cài silicon.', m: 'Thép không gỉ mạ vàng', q: '8 mm', k: 'Lau khăn khô.' },
  { s: 'UT', t: 'trang_suc', hot: 3, n: 'Dây Chuyền Hạc Giấy Origami Màu Bạc, Quà Sinh Nhật', p: 129000, i: ['origami-crane-necklace'], o: [['Không khắc', 129000], ['Khắc tên', 169000]], d: 'Mặt hạc gấp nét gọn. Khắc tên tối đa 8 chữ, nhắn Shop nội dung khắc. Hàng khắc tên không đổi trả vì đổi ý.', m: 'Bạc S925', q: 'Dây 42 + 5 cm', k: 'Cất hộp kín.' },
  { s: 'UT', t: 'trang_suc', hot: 2, n: 'Ghim Cài Áo Men Hình Mèo Đen Mắt Vàng', p: 35000, i: ['punk-enamel-pin'], o: [['1 ghim', 35000], ['Bộ 3 ghim', 95000]], d: 'Cài áo khoác, balo hay nón đều xinh. Chốt bướm chắc.', m: 'Hợp kim tráng men', q: '2,5 cm', k: 'Lau khô.' },
  { s: 'UT', t: 'dong_ho', hot: 2, n: 'Đồng Hồ Quả Quýt Dây Xích Kiểu Cổ, Quà Tặng Bố', p: 255000, i: ['a-pocket-watch-laying-on-a-black-and-orange-background'], d: 'Nắp mở, dây xích gài túi áo. Máy pin.', m: 'Hợp kim', q: 'Mặt 4,5 cm', k: 'Tránh nước.' },
  { s: 'UT', t: 'dong_ho', hot: 3, n: 'Đồng Hồ Gỗ Tre Dây Da Màu Bò, Nhẹ Tay Độc Lạ', p: 375000, i: ['modern-bamboo-wristwatch'], d: 'Vỏ tre thật nên mỗi chiếc một vân. Rất nhẹ, khoảng 35 g.', m: 'Tre, da', q: 'Mặt 4 cm', k: 'Không đi mưa, không rửa nước.' },
  { s: 'UT', t: 'dong_ho', hot: 4, n: 'Đồng Hồ Nam Nữ Mặt Trắng Dây Da Đen, Mỏng Nhẹ Đi Làm', p: 299000, i: ['stone-finish-analogue-watch'], d: 'Mặt trắng kim mảnh, đeo công sở rất hợp. Chống nước khi rửa tay.', m: 'Thép, dây da', q: 'Mặt 3,8 cm, dày 7 mm', k: 'Lau dây khô sau khi đổ mồ hôi.' },

  // Vườn Hương Handmade
  { s: 'VH', t: 'lam_dep', hot: 4, n: 'Dầu Dưỡng Râu Tóc Mùi Gỗ Tuyết Tùng 30ml, Mềm Không Bết', p: 159000, i: ['beard-oil-product-photo'], d: 'Hai ba giọt cho một lần dùng. Thử ở cổ tay trước nếu da nhạy cảm.', m: 'Dầu jojoba, hạnh nhân', q: 'Chai 30 ml có ống nhỏ giọt', k: 'Tránh nắng, dùng trong 12 tháng.' },
  { s: 'VH', t: 'lam_dep', hot: 4, n: 'Viên Thả Bồn Tắm Sủi Bọt Xanh Trắng, Thư Giãn Cuối Ngày', p: 45000, i: ['blue-and-white-bath-bombs'], o: [['1 viên', 45000], ['Hộp 4 viên', 159000]], d: 'Thả vào nước ấm, sủi khoảng 3 phút. Màu không bám bồn. Ngâm chân cũng được, bẻ đôi viên là vừa.', m: 'Baking soda, muối biển, tinh dầu', q: '120 g mỗi viên', k: 'Để khô, dùng trong 6 tháng.' },
  { s: 'VH', t: 'nen_thom', hot: 5, n: 'Nến Thơm Sáp Đậu Nành Hũ Sứ Trắng Nắp Gỗ, Cháy 40 Giờ', p: 189000, i: ['diy-organic-candle'], o: [['Trà trắng', 189000], ['Gỗ đàn hương', 189000], ['Cam quế', 189000]], d: 'Mùi nhẹ, không gắt đầu. Lần đầu đốt ít nhất 2 giờ cho mặt sáp chảy đều.', m: 'Sáp đậu nành, bấc cotton', q: '200 g', k: 'Tỉa bấc 5 mm trước khi đốt.' },
  { s: 'VH', t: 'nen_thom', hot: 4, n: 'Nến Thơm Mini Hũ Thủy Tinh Có Nắp, Quà Cảm Ơn Khách Mời', p: 65000, i: ['mini-soy-candle'], o: [['1 hũ', 65000], ['Bộ 3 hũ', 179000]], d: 'Cháy khoảng 12 giờ. Hết nến rửa hũ đựng đồ nhỏ rất tiện.', m: 'Sáp đậu nành', q: '60 g', k: 'Không để gần rèm.' },
  { s: 'VH', t: 'lam_dep', hot: 3, n: 'Mặt Nạ Than Hoạt Tính Dạng Hũ 50g, Rửa Sạch Dễ', p: 125000, i: ['jar-of-activated-charcoal-facemask'], d: 'Đắp mỏng 10 phút, tuần một hai lần. Ngưng dùng nếu thấy rát.', m: 'Than tre, đất sét', q: 'Hũ 50 g', k: 'Đậy kín, dùng trong 6 tháng sau khi mở.' },
  { s: 'VH', t: 'lam_dep', hot: 4, n: 'Bộ 5 Cọ Trang Điểm Cán Tre Lông Mềm, Kèm Túi Vải', p: 175000, i: ['makeup-brushes-on-marble'], d: 'Đủ cọ phấn, má, mắt và chải mày. Lông tổng hợp không rụng.', m: 'Tre, sợi tổng hợp', q: '5 cây', k: 'Giặt dầu gội, phơi ngang.' },
  { s: 'VH', t: 'lam_dep', hot: 5, n: 'Son Dưỡng Môi Có Màu Hồng Đào, Không Chì, Mềm Môi Cả Ngày', p: 75000, i: ['tube-of-lip-balm'], o: [['Hồng đào', 75000], ['Không màu', 69000]], d: 'Lên màu rất nhẹ, hợp đi học đi làm.', m: 'Sáp ong, bơ hạt mỡ', q: '4,5 g', k: 'Dưới 30 độ.' },
  { s: 'VH', t: 'lam_dep', hot: 3, n: 'Bình Nhấn Đựng Sữa Tắm Nước Rửa Tay 300ml Màu Trắng', p: 55000, i: ['white-pump-bottle-sits-on-a-white-porcelain-sink'], o: [['1 bình', 55000], ['Bộ 3 bình', 149000]], d: 'Vòi nhấn êm, đáy chống trượt. Bán bình rỗng, kèm nhãn dán.', m: 'Nhựa PET', q: '300 ml', k: 'Tráng nước ấm trước khi dùng.' },
  { s: 'VH', t: 'lam_dep', hot: 4, n: 'Bàn Chải Đánh Răng Cán Tre Lông Mềm, Bộ 6 Cây Cả Nhà Dùng', p: 85000, i: ['wooden-toothbrushes-lined-on-bright-pink-background'], d: 'Cán tre nhẹ, mỗi cây đánh số để khỏi nhầm.', m: 'Tre, nylon', q: 'Bộ 6 cây', k: 'Để nơi khô ráo.' },

  // Shop tạm nghỉ và Shop bị khóa
  { s: 'PC', t: 'dien_tu', hot: 2, n: 'Máy Ảnh Phim Cơ Cũ Còn Hoạt Động, Kèm Ống Kính 50mm', p: 2650000, i: ['vintage-film-camera-on-grey-background'], stock: 1, d: 'Máy đã lau ống ngắm, đo sáng còn chạy. Có vài vết xước ở đáy, Shop chụp riêng nếu bạn hỏi.', m: 'Kim loại', q: 'Phim 35 mm', k: 'Để hộp chống ẩm.' },
  { s: 'PC', t: 'dien_tu', hot: 1, n: 'Máy Ảnh Kỹ Thuật Số Ống Kính Rời Đã Qua Sử Dụng', p: 6900000, i: ['product-photography-camera', 'lenses-lattes'], stock: 1, d: 'Ngoại hình khoảng 95%, kèm pin, sạc và dây đeo.', m: 'Nhựa, kim loại', q: 'Kèm ống 18-55 mm', k: 'Tránh ẩm.' },
  { s: 'PC', t: 'dien_tu', hot: 1, n: 'Chân Máy Ảnh Nhôm Cao 1m6 Kèm Túi, Quay Video Tại Nhà', p: 390000, i: ['in-home-camera-set-up'], d: 'Chỉ gồm chân máy và túi đựng. Đèn trong ảnh không kèm.', m: 'Nhôm', q: 'Cao 50-160 cm, chịu 3 kg', k: 'Lau khô khớp nối.' },
  { s: 'GS', t: 'tui', hot: 0, n: 'Túi Hiệu Xả Kho Giá Sốc Chỉ Hôm Nay', p: 99000, i: ['red-purse-with-gold-chain'], d: 'Giá sốc, số lượng có hạn.', m: 'Không rõ', q: 'Một cỡ', k: 'Lau khô.' },
];

// Người mua. Số điện thoại 09000000xx là số minh họa.
const buyers = [
  { mail: 'customer.a', name: 'Nguyễn Minh An', at: ['Thành phố Huế', 'Phường Phú Xuân', '15 Đường Sen Hồng'], more: [['Thành phố Đà Nẵng', 'Phường Thanh Khê', 'Tầng 4, Tòa nhà Cánh Buồm, 88 Đường Nắng Mai']] },
  { mail: 'customer.b', name: 'Trần Ngọc Mai', at: ['Thành phố Đà Nẵng', 'Phường Hải Châu', '203 Đường Mây Trắng'] },
  { mail: 'khach.linh', name: 'Phạm Khánh Linh', at: ['Thành phố Hà Nội', 'Phường Ba Đình', '12 Ngõ Hoa Sữa'] },
  { mail: 'khach.tuan', name: 'Lê Anh Tuấn', at: ['Thành phố Hồ Chí Minh', 'Phường Bình Dương', 'Căn 1207, Chung cư Hoa Nắng'] },
  { mail: 'khach.thao', name: 'Đặng Phương Thảo', at: ['Thành phố Cần Thơ', 'Phường Cái Khế', '5 Đường Bến Nước'] },
  { mail: 'khach.duy', name: 'Hoàng Đức Duy', at: ['Thành phố Hải Phòng', 'Phường Lê Đại Hành', '77 Đường Hải Âu'] },
  { mail: 'khach.nhi', name: 'Võ Yến Nhi', at: ['Tỉnh Khánh Hòa', 'Phường Bắc Nha Trang', '31 Đường Sao Biển'] },
  { mail: 'khach.long', name: 'Bùi Thành Long', at: ['Tỉnh Nghệ An', 'Phường Vinh Phú', '8 Đường Bông Lúa'] },
  { mail: 'khach.my', name: 'Huỳnh Trà My', at: ['Thành phố Hồ Chí Minh', 'Phường Phú Lợi', '119 Đường Hoa Mai'] },
  { mail: 'khach.quan', name: 'Đinh Minh Quân', at: ['Thành phố Hà Nội', 'Phường Cầu Giấy', 'Phòng 302, Ký túc xá Bình Minh'] },
  { mail: 'khach.ha', name: 'Lý Thu Hà', at: ['Tỉnh Lâm Đồng', 'Phường Cam Ly - Đà Lạt', '24 Dốc Mimosa'] },
  { mail: 'khach.phuc', name: 'Cao Hồng Phúc', at: ['Tỉnh Đắk Lắk', 'Phường Buôn Ma Thuột', '60 Đường Hạt Cà Phê'] },
  { mail: 'khach.vy', name: 'Mạc Tường Vy', at: ['Thành phố Huế', 'Phường Vỹ Dạ', '9 Đường Hàng Cau'] },
  { mail: 'khach.son', name: 'Dương Hải Sơn', at: ['Thành phố Đà Nẵng', 'Phường Sơn Trà', '140 Đường Gió Lộng'] },
];

// Đánh giá theo nhóm hàng: [sao, lời]. Có cả khen, chê và đánh giá không lời.
const reviews = {
  'Thời trang nam': [[5, 'Vải dày hơn mình nghĩ, mặc lên đứng form. Mình 1m70 62kg mặc M vừa đẹp.'], [5, 'Mua lần thứ ba rồi, lần này lấy cho cả nhóm đi team building. Màu đều, không cái nào lem.'], [5, 'Shop gói kỹ, có gấp giấy bên trong. Giặt hai lần chưa thấy xù.'], [4, 'Áo đẹp, chỉ thừa hơi nhiều chỉ ở tay, cắt đi là ổn.'], [4, 'Form rộng thật, ai thích vừa người thì nên lùi một cỡ.'], [5, 'Chồng mặc khen mát. Sẽ ủng hộ màu khác.'], [3, 'Màu ngoài đời nhạt hơn ảnh một chút, chất ổn.'], [5, ''], [2, 'Đặt L mà cổ áo hơi rộng, mặc bị trễ. Shop có xin lỗi và hướng dẫn đổi.'], [4, 'Giao hơi lâu nhưng hàng đúng mô tả.']],
  'Thời trang nữ': [[5, 'Váy lên dáng xinh lắm, mình 1m56 47kg mặc S vừa khít. Đi biển chụp hình siêu nổi.'], [5, 'Shop tư vấn size đúng luôn. Vải có lót nên không lo.'], [4, 'Đẹp nhưng dây áo hơi dài, phải tự chỉnh lại.'], [5, 'Mặc đi đám cưới được khen quá trời. Cảm ơn Shop nha.'], [3, 'Vải mỏng hơn mình tưởng, màu thì đẹp.'], [5, 'Đường may kỹ, ủi nhẹ là phẳng.'], [4, 'Đúng hình, giao nhanh. Trừ một sao vì hộp hơi móp.'], [5, ''], [1, 'Mình nhận nhầm màu, đang chờ Shop đổi lại.'], [5, 'Mẹ mình mặc cũng hợp, sẽ mua thêm màu trắng.']],
  'Mẹ & Bé': [[5, 'Bé nhà mình 3 tuổi 14kg mặc cỡ 100 vừa, còn rộng được vài tháng nữa.'], [5, 'Vải mềm, bé mặc không gãi. Mẹ ưng.'], [5, 'Con thích quá mang đi ngủ luôn, bật đèn sáng cả phòng.'], [4, 'Đẹp, nhưng cỡ hơi nhỏ, nên tăng một cỡ cho chắc.'], [5, 'Shop dễ thương, tặng thêm kẹp tóc cho bé.'], [3, 'Giao đúng hàng nhưng nút hơi lỏng, mình tự khâu lại.'], [5, '']],
  'Giày dép': [[5, 'Êm chân thật, mình đứng bán hàng cả ngày đỡ mỏi hẳn.'], [5, 'Đúng cỡ như mô tả, chân dài 25cm mình đi 40.'], [4, 'Giày đẹp, mới đi hơi cứng gót, hai ba hôm thì mềm.'], [5, 'Đi Tà Năng một chuyến về vẫn ngon, đế bám tốt.'], [3, 'Đẹp nhưng dễ bám bụi, lau hoài.'], [2, 'Một bên keo dán chưa sạch. Shop hẹn đổi đôi khác.'], [5, '']],
  'Túi & phụ kiện': [[5, 'Túi xinh hơn ảnh, đựng vừa laptop 13 inch với sổ và ví.'], [5, 'Đi chơi ai cũng hỏi mua ở đâu. Màu đáng yêu.'], [4, 'Khóa kéo hơi rít lúc đầu, dùng vài bữa thì trơn.'], [5, 'Được tặng túi vải đựng, gói hàng chỉn chu.'], [3, 'Có mùi da hơi nồng, treo hai ngày thì hết.'], [4, 'Đúng mô tả, dây đeo dài vừa.'], [5, ''], [2, 'Bị trầy nhẹ ở góc, Shop hoàn một phần tiền cho mình.']],
  'Đồng hồ & trang sức': [[5, 'Nhỏ xinh, đeo cả ngày không ngứa tai.'], [5, 'Mua tặng bạn, bạn thích lắm. Có hộp đựng đàng hoàng.'], [4, 'Đồng hồ đẹp, dây hơi cứng lúc đầu.'], [5, 'Khắc tên rõ nét, đúng chữ mình gửi.'], [3, 'Đẹp nhưng nhỏ hơn mình hình dung, nên đọc kỹ kích thước.'], [5, '']],
  'Thiết bị điện tử': [[5, 'Âm trầm ấm, pin trâu, nghe cả tuần đi làm mới sạc.'], [5, 'Sạc nhanh, không nóng. Mua thêm một củ để ở công ty.'], [4, 'Nghe tốt trong tầm giá, đeo lâu hơi ấm tai.'], [5, 'Chạy bộ 5km không rơi lần nào.'], [3, 'Kết nối laptop thỉnh thoảng phải bật lại, điện thoại thì ổn.'], [1, 'Dùng được ba hôm thì mất tiếng một bên, đã gửi yêu cầu trả hàng.'], [5, 'Shop thử máy quay video gửi trước khi giao, uy tín.'], [4, 'Dây chắc, đầu cắm vừa khít.'], [5, '']],
  'Nhà bếp': [[5, 'Bào tỏi nhanh gọn, tay không ám mùi. Đáng tiền.'], [5, 'Đồ gỗ lau dầu sẵn, thơm mùi gỗ. Mẹ mình thích lắm.'], [4, 'Ly dày dặn, màu ngoài đời đậm hơn ảnh xíu.'], [5, 'Mấy đứa nhỏ tranh nhau cắt dưa hấu.'], [3, 'Lưới lọc còn lọt chút bã mịn, xay thô thì hết.'], [5, 'Gói chống sốc nhiều lớp, không sứt mẻ gì.'], [2, 'Nhận hàng bị nứt một góc, đang trao đổi với Shop.'], [5, '']],
  'Nhà cửa & đời sống': [[5, 'Cây khỏe, đi từ Đà Nẵng ra Hà Nội vẫn xanh.'], [5, 'Đèn sáng dịu, phòng ngủ ấm hẳn.'], [4, 'Kệ chắc, lắp một mình được. Một tầng hơi lệch nhẹ.'], [5, 'Màu vàng đẹp đúng như ảnh, đặt sofa xám hợp lắm.'], [3, 'Bình nhỏ hơn mình nghĩ, nhưng đẹp.'], [5, 'Giao hàng gọi trước, anh shipper bê lên tận nhà.'], [5, '']],
  'Góc làm việc': [[5, 'Đèn đứng vững, xoay góc nào cũng được. Học khuya đỡ mỏi mắt.'], [5, 'Giấy dày viết bút mực không lem mặt sau.'], [4, 'Khay đẹp, giá mà có thêm cỡ lớn hơn.'], [5, 'Bàn làm việc gọn hẳn, đồng nghiệp hỏi mua theo.'], [4, 'Ổn, giao đúng hẹn.'], [5, '']],
  'Chăm sóc cá nhân': [[5, 'Mùi trà trắng nhẹ, đốt cả tối không nhức đầu.'], [5, 'Son mềm môi, màu nhẹ đi học được.'], [4, 'Cọ mềm, không rụng lông. Cán tre cầm thích tay.'], [5, 'Thả một viên là thơm cả phòng tắm, con nít mê.'], [3, 'Mùi gỗ hơi nồng với mình, ai thích mùi đậm sẽ hợp.'], [5, 'Shop viết tay thiệp cảm ơn, dễ thương ghê.'], [5, '']],
};
// Một lời đánh giá vi phạm, quản trị đã ẩn.
const badReview = [1, 'Shop lừa đảo, ai cần hàng rẻ hơn nhắn mình qua số ngoài sàn nhé!!!'];

// Voucher. from/to: số ngày so với hôm nay. stop: đã dừng. full: chỉ còn đúng số lượt đã dùng.
const vouchers = [
  { s: 'AN', code: 'ANNHIEN20K', type: 'FIXED', value: 20000, min: 199000, from: -40, to: 60, limit: 500, each: 5 },
  { s: 'AN', code: 'ANHOODIE10', type: 'PERCENT', value: 10, min: 250000, cap: 40000, from: -10, to: 20, limit: 200, each: 2 },
  { s: 'AN', code: 'ANTET50K', type: 'FIXED', value: 50000, min: 499000, from: 12, to: 45, limit: 100, each: 1 },
  { s: 'AN', code: 'ANTHU15K', type: 'FIXED', value: 15000, min: 99000, from: -90, to: -30, limit: 300, each: 1 },
  { s: 'MX', code: 'MAYXANH8', type: 'PERCENT', value: 8, min: 150000, cap: 50000, from: -30, to: 60, limit: 400, each: 3 },
  { s: 'MX', code: 'MAYDUNG30K', type: 'FIXED', value: 30000, min: 300000, from: -20, to: 40, limit: 100, each: 1, stop: true },
  { s: 'NT', code: 'NANGTHO25K', type: 'FIXED', value: 25000, min: 250000, from: -30, to: 45, limit: 300, each: 3 },
  { s: 'NT', code: 'DAMXINH12', type: 'PERCENT', value: 12, min: 350000, cap: 60000, from: -5, to: 10, limit: 80, each: 1 },
  { s: 'BP', code: 'BUOCPHO40K', type: 'FIXED', value: 40000, min: 400000, from: -30, to: 30, limit: 200, each: 2 },
  { s: 'KD', code: 'KEODEO15K', type: 'FIXED', value: 15000, min: 200000, from: -30, to: 60, limit: 300, each: 5 },
  { s: 'AV', code: 'AMVANG10', type: 'PERCENT', value: 10, min: 200000, cap: 45000, from: -30, to: 30, limit: 300, each: 3 },
  { s: 'BM', code: 'BEPMAN10K', type: 'FIXED', value: 10000, min: 99000, from: -30, to: 60, limit: 500, each: 5 },
  { s: 'UT', code: 'COUT20K', type: 'FIXED', value: 20000, min: 199000, from: -30, to: 60, limit: 300, each: 3 },
  { s: 'VH', code: 'HUONG5', type: 'PERCENT', value: 5, min: 99000, cap: 20000, from: -30, to: 60, limit: 500, each: 5 },
  { s: null, code: 'PBL6CHAO15K', type: 'FIXED', value: 15000, min: 120000, from: -60, to: 90, limit: 2000, each: 5 },
  { s: null, code: 'CUOITUAN6', type: 'PERCENT', value: 6, min: 300000, cap: 50000, from: -20, to: 30, limit: 500, each: 3 },
  { s: null, code: 'TETSOM100K', type: 'FIXED', value: 100000, min: 999000, from: 15, to: 50, limit: 100, each: 1 },
  { s: null, code: 'KHAITRUONG', type: 'FIXED', value: 30000, min: 200000, from: -100, to: -45, limit: 1000, each: 1 },
];

// Hội thoại. b: người mua · s: Shop. {sp} gửi kèm sản phẩm theo tên bắt đầu bằng…, {don} gửi kèm đơn gần nhất với Shop đó.
const chats = [
  { buyer: 'customer.a', shop: 'AN', days: 1, unread: 1, lines: [['b', 'Shop ơi áo này mình 1m68 58kg mặc size nào ạ?', { sp: 'Áo Hoodie' }], ['s', 'Dạ chào bạn, mẫu này form rộng nên bạn mặc M là đẹp ạ. Thích rộng hẳn thì lấy L nha.'], ['b', 'Mặc M có bị ngắn tay không Shop?'], ['s', 'Tay cỡ M dài 60cm, chạm mu bàn tay luôn ạ.'], ['b', 'Ok để mình đặt M'], ['s', 'Dạ Shop cảm ơn, bạn đặt trước 16h là Shop gửi trong hôm nay ạ 🧡']] },
  { buyer: 'customer.a', shop: 'AV', days: 3, pin: true, lines: [['b', 'Tai nghe này dùng chung với laptop được không ạ?', { sp: 'Tai Nghe Bluetooth Chụp' }], ['s', 'Được bạn nhé, laptop có Bluetooth là kết nối được. Hết pin thì cắm dây 3,5 mm dùng tiếp.'], ['b', 'Bảo hành sao Shop?'], ['s', 'Lỗi do nhà sản xuất Shop đổi mới trong 7 ngày ạ. Bạn nhớ giữ lại hộp giúp Shop.']] },
  { buyer: 'customer.a', shop: 'MX', days: 6, lines: [['b', 'Đơn này khi nào gửi vậy Shop?', { don: true }], ['s', 'Dạ cây phải tưới và bọc gốc trước một ngày, chiều nay Shop bàn giao cho bên giao ạ.'], ['b', 'Vâng Shop bọc kỹ giúp mình nha'], ['s', 'Dạ yên tâm ạ, Shop bọc hai lớp và dán nhãn hàng dễ vỡ.']] },
  { buyer: 'customer.a', shop: 'UT', days: 12, mute: true, lines: [['b', 'Dây chuyền khắc tên thì mất bao lâu ạ?', { sp: 'Dây Chuyền Hạc' }], ['s', 'Khắc thêm 1 ngày thôi bạn ơi. Tối đa 8 chữ, có dấu được nha.'], ['s', 'Shop vừa về thêm mẫu túi mới, bạn ghé xem nhé.']] },
  { buyer: 'customer.b', shop: 'NT', days: 0, unread: 2, lines: [['b', 'Đầm này còn màu trắng size S không ạ?', { sp: 'Đầm Hai Dây' }], ['s', 'Còn bạn ơi, bạn cho Shop xin chiều cao cân nặng nhé.'], ['b', '1m55 45kg'], ['s', 'Vậy S vừa đẹp luôn ạ.'], ['s', 'Shop đang có mã NANGTHO25K, đơn từ 250k giảm 25k đó bạn.']] },
  { buyer: 'customer.b', shop: 'AN', days: 2, shopUnread: 1, lines: [['b', 'Mình muốn đổi sang màu xám được không, đơn vừa đặt xong', { don: true }], ['s', 'Dạ đơn chưa gọi lấy hàng nên bạn hủy rồi đặt lại màu xám giúp Shop nhé.'], ['b', 'Ok Shop, mình đặt lại rồi, Shop gửi sớm giúp mình']] },
  { buyer: 'khach.linh', shop: 'AN', days: 0, shopUnread: 2, lines: [['b', 'Shop có xuất hóa đơn cho công ty không ạ?'], ['b', 'Mình cần 30 áo thun xanh dương đủ size']] },
  { buyer: 'khach.tuan', shop: 'AN', days: 1, shopUnread: 1, lines: [['b', 'Áo khoác jean còn XL không Shop', { sp: 'Áo Khoác Jean' }], ['s', 'Còn ạ, XL hợp 71-80 kg nha bạn.'], ['b', 'Mình 82kg mặc được không ta']] },
  { buyer: 'khach.thao', shop: 'AN', days: 8, archive: true, lines: [['b', 'Shop ơi mình nhận hàng rồi, áo đẹp lắm'], ['s', 'Shop cảm ơn bạn nhiều ạ. Bạn đánh giá giúp Shop nha!'], ['b', 'Mình đánh giá 5 sao rồi đó']] },
  { buyer: 'khach.duy', shop: 'BP', days: 4, lines: [['b', 'Giày leo núi mình đi 41 thường, lấy size mấy?', { sp: 'Giày Leo Núi' }], ['s', 'Bạn mang vớ dày thì lấy 42 nhé.'], ['b', 'Đi Lảo Thẩn mùa này ổn không Shop?'], ['s', 'Ổn bạn ơi, đế bám tốt. Bạn đi thử quanh nhà 2-3 hôm cho mềm cổ giày rồi hãy đi nha.']] },
  { buyer: 'khach.nhi', shop: 'KD', days: 2, lines: [['b', 'Bé mình 12kg cao 88cm lấy size 90 hay 100 ạ?', { sp: 'Đầm Bé Gái Kẻ' }], ['s', 'Dạ 90 là vừa mẹ nha, muốn mặc lâu thì lấy 100 thắt nơ vào vẫn xinh.']] },
  { buyer: 'khach.my', shop: 'VH', days: 1, unread: 1, lines: [['b', 'Nến có mùi nào dịu cho phòng ngủ không Shop?', { sp: 'Nến Thơm Sáp' }], ['s', 'Dạ trà trắng là nhẹ nhất ạ. Bạn đốt trước khi ngủ 1 tiếng rồi tắt là thơm vừa.']] },
  { buyer: 'khach.ha', shop: 'BM', days: 5, lines: [['b', 'Tô gỗ có bị mốc không Shop?', { sp: 'Tô Gỗ' }], ['s', 'Dùng xong rửa rồi lau khô ngay thì không sao bạn nhé. Mỗi tháng lau một lớp dầu ăn mỏng nữa là bền.'], ['b', 'Cảm ơn Shop, đặt 1 cái 25cm nha']] },
];

const quickReplies = {
  AN: ['Dạ Shop chào bạn, bạn cho Shop xin chiều cao và cân nặng để tư vấn cỡ ạ.', 'Mẫu này còn hàng, đặt trước 16h Shop gửi trong ngày ạ.', 'Bạn giữ nguyên mác và chưa giặt thì Shop đổi cỡ trong 7 ngày nhé.', 'Shop cảm ơn bạn đã ủng hộ. Bạn đánh giá giúp Shop nha!'],
  MX: ['Hàng dễ vỡ Shop bọc hai lớp chống sốc ạ.', 'Bạn quay lại lúc mở hộp giúp Shop, có lỗi Shop xử lý ngay ạ.'],
  NT: ['Bạn cho Shop xin số đo ba vòng để chọn cỡ chuẩn hơn ạ.'],
};

module.exports = { categories, types, stores, products, buyers, reviews, badReview, vouchers, chats, quickReplies };
