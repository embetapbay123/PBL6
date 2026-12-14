#!/usr/bin/env node
/** Append synthetic demo data through business APIs. Never reset shared data or call paid providers. */
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module'),{createHash}=require('node:crypto');
const DATASET='marketplace-expansion-2026-v1';
const idFor=label=>{const h=createHash('sha256').update(DATASET+':'+label).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const storePlan=[
 {key:'AN',owner:'owner.a@pbl6.test',name:'An Nhiên Studio',count:8,brand:'Studio',category:null,existing:true},
 {key:'MX',owner:'owner.b@pbl6.test',name:'Mây Xanh Living',count:8,brand:'Living',category:null,existing:true},
 {key:'NEP',owner:'seed26.owner.nep@pbl6.test',name:'Nếp Việt Wear',count:12,brand:'Nếp Việt',category:'Thời trang',fee:18000},
 {key:'GOC',owner:'seed26.owner.goc@pbl6.test',name:'Góc Nhỏ Home',count:12,brand:'Góc Nhỏ',category:'Nhà cửa & đời sống',fee:22000},
 {key:'MOC',owner:'seed26.owner.moc@pbl6.test',name:'Mộc & Mây Workspace',count:12,brand:'Mộc & Mây',category:'Góc làm việc',fee:20000},
 {key:'NHE',owner:'seed26.owner.nhe@pbl6.test',name:'Bước Nhẹ Accessories',count:12,brand:'Bước Nhẹ',category:'Túi & phụ kiện',fee:15000},
];
const targets=['PENDING','CONFIRMED','PROCESSING','SHIPPED','COMPLETED','COMPLETED','COMPLETED','COMPLETED','CANCELLED'];
const DISTINCT_EXPANSION_ITEMS = [
 // AN (8)
 {key:'AN-01',storeKey:'AN',category:'Thời trang',title:'Váy hoa nhí mùa hè dáng xòe',price_vnd:389000,color:'Vàng hoa',sizes:['S','M','L','XL'],photos:['floral-sun-dress'],material:'Voan lụa mềm, lót cotton',dimensions:'Dài 105 cm',care:'Giặt tay nước lạnh'},
 {key:'AN-02',storeKey:'AN',category:'Thời trang',title:'Đầm trễ vai xanh ngọc thanh lịch',price_vnd:449000,color:'Xanh ngọc',sizes:['S','M','L','XL'],photos:['off-shoulder-green-dress'],material:'Cotton pha lụa thoáng mát',dimensions:'Dài 98 cm',care:'Giặt nhẹ, là hơi'},
 {key:'AN-03',storeKey:'AN',category:'Thời trang',title:'Váy chấm bi cổ điển dáng midi',price_vnd:399000,color:'Trắng chấm đen',sizes:['S','M','L','XL'],photos:['polka-dot-summer-dress'],material:'Kate mềm ít nhăn',dimensions:'Dài 108 cm',care:'Giặt máy chế độ nhẹ'},
 {key:'AN-04',storeKey:'AN',category:'Thời trang',title:'Đầm trắng linen dạo phố',price_vnd:429000,color:'Trắng kem',sizes:['S','M','L','XL'],photos:['white-summer-dress'],material:'100% linen tự nhiên',dimensions:'Dài 102 cm',care:'Phơi bóng râm'},
 {key:'AN-05',storeKey:'AN',category:'Thời trang',title:'Áo sơ mi kẻ caro đỏ flannel',price_vnd:289000,color:'Đỏ caro',sizes:['S','M','L','XL'],photos:['red-plaid-shirt'],material:'Cotton flannel chải bông',dimensions:'Phom suông',care:'Giặt riêng lần đầu'},
 {key:'AN-06',storeKey:'AN',category:'Thời trang',title:'Áo khoác bomber xanh navy khóa kéo',price_vnd:529000,color:'Xanh navy',sizes:['S','M','L','XL'],photos:['navy-blue-zip-up-jacket'],material:'Vải dù 2 lớp cản gió',dimensions:'Phom rộng vừa',care:'Không sấy nhiệt cao'},
 {key:'AN-07',storeKey:'AN',category:'Túi & phụ kiện',title:'Túi xách da nâu phối quai đen',price_vnd:459000,color:'Nâu bò',photos:['brown-purse-with-black-detail'],material:'Da PU cao cấp vân mịn',dimensions:'24 × 18 × 8 cm',care:'Lau bằng khăn ẩm'},
 {key:'AN-08',storeKey:'AN',category:'Túi & phụ kiện',title:'Túi mini họa tiết chanh vàng tươi',price_vnd:319000,color:'Vàng chanh',photos:['lemon-purse'],material:'Da tổng hợp chống thấm',dimensions:'19 × 15 × 6 cm',care:'Tránh vật sắc nhọn'},
 // MX (8)
 {key:'MX-01',storeKey:'MX',category:'Nhà cửa & đời sống',title:'Đèn ngủ treo trần ánh đồng ấm áp',price_vnd:489000,color:'Đồng ánh kim',photos:['copper-light-in-bedroom'],material:'Hợp kim sơn tĩnh điện',dimensions:'Đường kính 28 cm',care:'Lau khô định kỳ'},
 {key:'MX-02',storeKey:'MX',category:'Nhà cửa & đời sống',title:'Bình gốm cắm cành hoa trang trí',price_vnd:249000,color:'Trắng sứ',photos:['flower-buds-on-a-branch-sit-in-a-jug-of-water'],material:'Gốm sứ men mịn',dimensions:'Cao 22 cm',care:'Rửa nhẹ bằng nước ấm'},
 {key:'MX-03',storeKey:'MX',category:'Nhà cửa & đời sống',title:'Nến thơm sáp đậu nành hương gỗ thông',price_vnd:159000,color:'Kem tự nhiên',photos:['mini-soy-candle'],material:'Sáp đậu nành, tinh dầu tự nhiên',dimensions:'Hũ 120 g · cháy 25 giờ',care:'Cắt bấc còn 5 mm trước khi đốt'},
 {key:'MX-04',storeKey:'MX',category:'Nhà cửa & đời sống',title:'Bộ bình pha cà phê French Press & ly sứ',price_vnd:379000,color:'Đen thủy tinh',photos:['mug-of-coffee-and-a-french-press-on-a-window-sill'],material:'Thủy tinh chịu nhiệt & inox 304',dimensions:'Dung tích 600 ml',care:'Rửa sạch sau mỗi lần pha'},
 {key:'MX-05',storeKey:'MX',category:'Nhà cửa & đời sống',title:'Gối tựa lưng cotton vàng mù tạt',price_vnd:199000,color:'Vàng mù tạt',photos:['yellow-pillow-bedside-table'],material:'Vỏ cotton 100%, ruột bông gòn',dimensions:'45 × 45 cm',care:'Tháo vỏ giặt máy nhẹ'},
 {key:'MX-06',storeKey:'MX',category:'Góc làm việc',title:'Kệ màn hình gỗ tối giản',price_vnd:449000,color:'Gỗ sồi sáng',photos:['a-minimal-yet-cosy-workspace'],material:'Gỗ tần bì phủ dầu lau',dimensions:'52 × 22 × 9 cm',care:'Tránh ngâm nước lâu'},
 {key:'MX-07',storeKey:'MX',category:'Góc làm việc',title:'Giá đỡ máy tính bảng hợp kim nhôm',price_vnd:269000,color:'Bạc nhám',photos:['tablet-coffee'],material:'Hợp kim nhôm & đệm silicone',dimensions:'Gấp gọn 14 × 10 cm',care:'Lau bằng khăn mềm'},
 {key:'MX-08',storeKey:'MX',category:'Góc làm việc',title:'Cáp sạc nhanh bọc dù trắng 1.5m',price_vnd:149000,color:'Trắng',photos:['white-braided-iphone-cable'],material:'Sợi dù bện chống gãy gập',dimensions:'Dài 1.5 m',care:'Cuộn tròn khi cất giữ'},
 // NEP (12)
 {key:'NEP-01',storeKey:'NEP',category:'Thời trang',title:'Váy kẻ sọc cotton thoáng mát',price_vnd:319000,color:'Sọc xanh trắng',sizes:['S','M','L','XL'],photos:['girls-striped-dress'],material:'100% cotton mềm mịn',dimensions:'Dài 92 cm',care:'Giặt máy nước mát'},
 {key:'NEP-02',storeKey:'NEP',category:'Thời trang',title:'Đầm suông phối trắng xanh navy',price_vnd:379000,color:'Xanh navy',sizes:['S','M','L','XL'],photos:['navy-and-white-dress'],material:'Cotton lụa co giãn nhẹ',dimensions:'Dài 96 cm',care:'Không dùng chất tẩy mạnh'},
 {key:'NEP-03',storeKey:'NEP',category:'Thời trang',title:'Đầm dự tiệc trễ vai đỏ đô',price_vnd:589000,color:'Đỏ đô',sizes:['S','M','L','XL'],photos:['off-shoulder-red-cocktail-dress'],material:'Tuyết mưa dày dặn đứng phom',dimensions:'Dài 100 cm',care:'Giặt tay hoặc giặt khô'},
 {key:'NEP-04',storeKey:'NEP',category:'Thời trang',title:'Đầm dạ hội đen ánh satin',price_vnd:619000,color:'Đen',sizes:['S','M','L','XL'],photos:['shiny-black-cocktail-dress'],material:'Satin lụa bóng nhẹ',dimensions:'Dài 104 cm',care:'Là hơi ở nhiệt độ thấp'},
 {key:'NEP-05',storeKey:'NEP',category:'Thời trang',title:'Váy hai dây xanh coban đi biển',price_vnd:349000,color:'Xanh coban',sizes:['S','M','L','XL'],photos:['strappy-dress-in-blue'],material:'Voan cát thoáng nhẹ',dimensions:'Dài 110 cm',care:'Phơi nơi thoáng gió'},
 {key:'NEP-06',storeKey:'NEP',category:'Thời trang',title:'Đầm maxi họa tiết boho thêu tay',price_vnd:479000,color:'Họa tiết thổ cẩm',sizes:['S','M','L','XL'],photos:['womens-boho-dress'],material:'Cotton thô đũi mềm',dimensions:'Dài 118 cm',care:'Giặt tay nhẹ nhàng'},
 {key:'NEP-07',storeKey:'NEP',category:'Thời trang',title:'Áo khoác dáng dài kaki kem nam',price_vnd:749000,color:'Kem be',sizes:['S','M','L','XL'],photos:['man-poses-in-light-colored-overcoat'],material:'Kaki cotton 2 lớp',dimensions:'Dài ngang đùi',care:'Giặt khô để giữ phom'},
 {key:'NEP-08',storeKey:'NEP',category:'Thời trang',title:'Áo khoác bò nam wash cổ điển',price_vnd:559000,color:'Xanh denim',sizes:['S','M','L','XL'],photos:['man-unbuttoning-jean-jacket'],material:'Denim 13 oz bền chắc',dimensions:'Phom regular',care:'Giặt mặt trái'},
 {key:'NEP-09',storeKey:'NEP',category:'Thời trang',title:'Quần jeans nam stonewash ống đứng',price_vnd:489000,color:'Xanh wash',sizes:['S','M','L','XL'],photos:['mens-fashion-stonewash-jeans-and-boots'],material:'Denim cotton pha 2% spandex',dimensions:'Ống suông vừa',care:'Giặt lạnh, tránh sấy nóng'},
 {key:'NEP-10',storeKey:'NEP',category:'Thời trang',title:'Áo dài tay cotton đen basic',price_vnd:239000,color:'Đen',sizes:['S','M','L','XL'],photos:['long-sleeved-back-shirt'],material:'Cotton compact 220 g/m²',dimensions:'Phom ôm vừa',care:'Giặt máy bình thường'},
 {key:'NEP-11',storeKey:'NEP',category:'Thời trang',title:'Quần short đi biển nhanh khô',price_vnd:199000,color:'Xanh họa tiết',sizes:['S','M','L','XL'],photos:['swim-shorts'],material:'Polyester trượt nước',dimensions:'Trên gối',care:'Xả nước sạch sau khi bơi'},
 {key:'NEP-12',storeKey:'NEP',category:'Thời trang',title:'Áo khoác da dáng biker trẻ trung',price_vnd:649000,color:'Đen',sizes:['S','M','L','XL'],photos:['kids-leather-jacket'],material:'Da PU lì mềm mại',dimensions:'Phom chuẩn',care:'Lau bằng dung dịch dưỡng da'},
 // GOC (12)
 {key:'GOC-01',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Dụng cụ bào tỏi gừng inox cầm tay',price_vnd:89000,color:'Bạc inox',photos:['garlic-grater-kitchen-tool'],material:'Thép không gỉ 304',dimensions:'18 × 4.5 cm',care:'Rửa sạch và lau khô'},
 {key:'GOC-02',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Bộ dụng cụ gọt cắt rau củ đa năng',price_vnd:179000,color:'Xanh lá',photos:['kitchen-tools-for-vegetables'],material:'Nhựa PP & lưỡi thép sắc',dimensions:'Bộ 4 món',care:'Tránh nhiệt độ quá cao'},
 {key:'GOC-03',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Tô gỗ tự nhiên trộn salad',price_vnd:229000,color:'Nâu gỗ',photos:['knife-scraped-kale-into-wooden-bowl'],material:'Gỗ keo nguyên khối',dimensions:'Đường kính 24 cm',care:'Không ngâm trong máy rửa bát'},
 {key:'GOC-04',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Bàn bào sợi rau củ 5 lưỡi',price_vnd:219000,color:'Trắng xám',photos:['vegetable-slicer-in-kitchen'],material:'Nhựa ABS an toàn thực phẩm',dimensions:'28 × 11 cm',care:'Cẩn thận lưỡi dao khi rửa'},
 {key:'GOC-05',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Muỗng múc dưa hấu tròn hai đầu',price_vnd:79000,color:'Bạc',photos:['watermelon-scooper'],material:'Inox 304, tay cầm chống trượt',dimensions:'Dài 20 cm',care:'Rửa sạch sau khi dùng'},
 {key:'GOC-06',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Chén sứ trắng men mờ lòng sâu',price_vnd:119000,color:'Trắng sứ',photos:['white-bowl-surrounded-by-herbs-chilis-and-lime-slices'],material:'Sứ cao cấp nung 1280°C',dimensions:'Đường kính 16 cm',care:'Dùng được cho lò vi sóng'},
 {key:'GOC-07',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Giỏ mây đan dã ngoại kèm 2 ly',price_vnd:549000,color:'Nâu mây tự nhiên',photos:['wicker-picnic-basket-with-stemless-wine-glasses'],material:'Mây đan thủ công, lót vải',dimensions:'38 × 28 × 18 cm',care:'Bảo quản nơi khô ráo'},
 {key:'GOC-08',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Set 2 viên sủi bồn tắm hương biển',price_vnd:139000,color:'Xanh trắng',photos:['blue-and-white-bath-bombs'],material:'Muối khoáng & tinh dầu bạc hà',dimensions:'2 × 100 g',care:'Để nơi khô ráo thoáng mát'},
 {key:'GOC-09',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Hũ mặt nạ than hoạt tính 100g',price_vnd:189000,color:'Đen than',photos:['jar-of-activated-charcoal-facemask'],material:'Than tre hoạt tính & đất sét kaolin',dimensions:'Hũ 100 g',care:'Đậy kín nắp sau khi mở'},
 {key:'GOC-10',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Bình chiết sữa tắm gốm sứ vòi nhấn',price_vnd:169000,color:'Trắng',photos:['white-pump-bottle-sits-on-a-white-porcelain-sink'],material:'Gốm sứ tráng men, vòi nhựa ABS',dimensions:'350 ml',care:'Tránh va đập mạnh'},
 {key:'GOC-11',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Bộ 4 bàn chải tre thân thiện môi trường',price_vnd:99000,color:'Gỗ tre',photos:['wooden-toothbrushes-lined-on-bright-pink-background'],material:'Thân tre tự nhiên, lông mềm',dimensions:'Dài 18.5 cm',care:'Đặt nơi khô ráo sau khi chải'},
 {key:'GOC-12',storeKey:'GOC',category:'Nhà cửa & đời sống',title:'Bàn trà nhỏ gỗ teak đầu giường',price_vnd:689000,color:'Nâu gỗ teak',photos:['teak-headboard-table'],material:'Gỗ teak tự nhiên sơn mờ',dimensions:'45 × 40 × 50 cm',care:'Lau ẩm, tránh nắng gắt'},
 // MOC (12)
 {key:'MOC-01',storeKey:'MOC',category:'Góc làm việc',title:'Giá đỡ laptop nhôm tản nhiệt gấp gọn',price_vnd:349000,color:'Bạc',photos:['macbook-air-on-desk'],material:'Hợp kim nhôm CNC nguyên khối',dimensions:'Phù hợp laptop 11–16 inch',care:'Lau sạch bụi định kỳ'},
 {key:'MOC-02',storeKey:'MOC',category:'Góc làm việc',title:'Tai nghe chụp tai chống ồn chủ động',price_vnd:899000,color:'Đen nhám',photos:['noise-cancelling-headphones'],material:'Đệm da mềm, khung thép',dimensions:'Pin 30 giờ, Bluetooth 5.3',care:'Sạc bằng cáp Type-C đi kèm'},
 {key:'MOC-03',storeKey:'MOC',category:'Góc làm việc',title:'Tai nghe Bluetooth nhét tai đỏ đô',price_vnd:429000,color:'Đỏ đô',photos:['red-bluetooth-earbuds'],material:'Nhựa nhám nhẹ, nút tai silicone',dimensions:'Hộp sạc bỏ túi',care:'Tránh tiếp xúc nước trực tiếp'},
 {key:'MOC-04',storeKey:'MOC',category:'Góc làm việc',title:'Loa Bluetooth mini di động vàng chanh',price_vnd:499000,color:'Vàng chanh',photos:['yellow-portable-speaker'],material:'Vỏ bọc vải dệt chống bụi',dimensions:'10 × 10 × 4.5 cm',care:'Sạc đầy trước khi mang đi xa'},
 {key:'MOC-05',storeKey:'MOC',category:'Góc làm việc',title:'Micro thu âm USB lọc tạp âm',price_vnd:659000,color:'Đen',photos:['black-microphone-against-orange-photo'],material:'Thân kim loại kèm chân đế',dimensions:'Cổng USB Plug & Play',care:'Dùng màng lọc khi thu giọng'},
 {key:'MOC-06',storeKey:'MOC',category:'Góc làm việc',title:'Vòng đeo tay thông minh theo dõi sức khỏe',price_vnd:549000,color:'Đen',photos:['black-mi-band-smartwatch'],material:'Dây TPU êm tay, màn hình AMOLED',dimensions:'Chống nước 5ATM',care:'Lau khô dây sau khi tập'},
 {key:'MOC-07',storeKey:'MOC',category:'Góc làm việc',title:'Củ sạc nhanh PD 20W nhỏ gọn',price_vnd:199000,color:'Trắng',photos:['white-phone-charger-on-yellow'],material:'Nhựa chống cháy PC',dimensions:'Chân cắm dẹt tiêu chuẩn',care:'Rút khỏi ổ khi không dùng'},
 {key:'MOC-08',storeKey:'MOC',category:'Góc làm việc',title:'Ốp lưng điện thoại họa tiết hoa',price_vnd:129000,color:'Hoa nền trong',photos:['floral-iphone-cases'],material:'Silicone dẻo chống sốc 4 góc',dimensions:'Ôm khít nút bấm',care:'Lau bằng khăn ẩm nhẹ'},
 {key:'MOC-09',storeKey:'MOC',category:'Góc làm việc',title:'Bộ 6 bút chì kỹ thuật 2B đen mờ',price_vnd:79000,color:'Đen',photos:['hand-holding-black-pencil-on-red-background'],material:'Gỗ tuyết tùng, ngòi 2B mịn',dimensions:'Hộp 6 cây',care:'Gọt bằng chuốt sắc'},
 {key:'MOC-10',storeKey:'MOC',category:'Góc làm việc',title:'Máy ảnh kỹ thuật số nhỏ gọn du lịch',price_vnd:1490000,color:'Đen bạc',photos:['product-photography-camera'],material:'Thân hợp kim nhẹ',dimensions:'Kèm dây đeo cổ tay',care:'Bảo quản trong hộp chống ẩm'},
 {key:'MOC-11',storeKey:'MOC',category:'Góc làm việc',title:'Máy ảnh phim cổ điển sưu tầm',price_vnd:1290000,color:'Bạc đen',photos:['vintage-film-camera-on-grey-background'],material:'Kim loại & bọc da cổ điển',dimensions:'Dùng phim 35 mm',care:'Tránh bụi bẩn lọt vào ống kính'},
 {key:'MOC-12',storeKey:'MOC',category:'Góc làm việc',title:'Bộ ống kính rời gắn điện thoại macro',price_vnd:329000,color:'Đen',photos:['lenses-lattes'],material:'Thấu kính thủy tinh quang học',dimensions:'Kèm kẹp đa năng',care:'Dùng khăn lau kính chuyên dụng'},
 // NHE (12)
 {key:'NHE-01',storeKey:'NHE',category:'Túi & phụ kiện',title:'Giày sneaker cổ thấp phối đen trắng',price_vnd:589000,color:'Đen trắng',photos:['pair-of-black-and-white-sneakers'],material:'Da tổng hợp & đế cao su êm',dimensions:'Size 38–43',care:'Lau sạch bằng bàn chải mềm'},
 {key:'NHE-02',storeKey:'NHE',category:'Túi & phụ kiện',title:'Giày vải skate xanh navy đế cao su',price_vnd:469000,color:'Xanh navy',photos:['pair-of-navy-blue-skate-shoes'],material:'Vải canvas dày dặn',dimensions:'Size 37–43',care:'Phơi nơi râm mát'},
 {key:'NHE-03',storeKey:'NHE',category:'Túi & phụ kiện',title:'Giày sneaker cổ cao đỏ nổi bật',price_vnd:699000,color:'Đỏ',photos:['red-led-high-top-sneakers'],material:'Vải dệt thoáng khí',dimensions:'Size 38–43',care:'Không ngâm nước quá lâu'},
 {key:'NHE-04',storeKey:'NHE',category:'Túi & phụ kiện',title:'Giày boot leo núi da lộn chống trượt',price_vnd:849000,color:'Nâu đất',photos:['rugged-hiking-boots-stood-on-rocks'],material:'Da lộn chống bám bẩn',dimensions:'Size 39–44',care:'Dùng xịt chống thấm định kỳ'},
 {key:'NHE-05',storeKey:'NHE',category:'Túi & phụ kiện',title:'Kính mát gọng vuông trắng thời trang',price_vnd:229000,color:'Trắng',photos:['bold-white-framed-sunglasses-on-white-background'],material:'Nhựa Acetate nhẹ, tròng UV400',dimensions:'Ngang 14.2 cm',care:'Cất trong hộp kính đi kèm'},
 {key:'NHE-06',storeKey:'NHE',category:'Túi & phụ kiện',title:'Kính mát gọng kim loại bạc UV400',price_vnd:259000,color:'Bạc',photos:['pair-of-silver-framed-sunglasses-on-a-stone-surface'],material:'Hợp kim không gỉ siêu nhẹ',dimensions:'Ngang 14 cm',care:'Lau tròng bằng khăn mềm'},
 {key:'NHE-07',storeKey:'NHE',category:'Túi & phụ kiện',title:'Vòng tay kim loại chạm khắc boho',price_vnd:149000,color:'Bạc cổ',photos:['boho-bangle-bracelet'],material:'Hợp kim mạ bạc giả cổ',dimensions:'Điều chỉnh vừa cổ tay',care:'Tránh tiếp xúc hóa chất'},
 {key:'NHE-08',storeKey:'NHE',category:'Túi & phụ kiện',title:'Khuyên tai bạc hình voi nhỏ xinh',price_vnd:139000,color:'Bạc',photos:['elephant-earrings'],material:'Bạc S925 không kích ứng',dimensions:'1.2 × 0.9 cm',care:'Lau sáng bằng khăn bạc'},
 {key:'NHE-09',storeKey:'NHE',category:'Túi & phụ kiện',title:'Dây chuyền mặt hạc giấy origami',price_vnd:179000,color:'Vàng hồng',photos:['origami-crane-necklace'],material:'Thép titan mạ PVD bền màu',dimensions:'Dây dài 45 cm',care:'Tháo ra khi tắm bơi'},
 {key:'NHE-10',storeKey:'NHE',category:'Túi & phụ kiện',title:'Đồng hồ đeo tay mặt gỗ tre tối giản',price_vnd:529000,color:'Nâu gỗ tre',photos:['modern-bamboo-wristwatch'],material:'Vỏ gỗ tre tự nhiên, máy Quartz',dimensions:'Mặt 40 mm',care:'Hạn chế ngâm nước sâu'},
 {key:'NHE-11',storeKey:'NHE',category:'Túi & phụ kiện',title:'Đồng hồ kim mặt vân đá dây da',price_vnd:649000,color:'Xám đá',photos:['stone-finish-analogue-watch'],material:'Mặt kính khoáng, dây da thật',dimensions:'Mặt 38 mm, chống nước 3ATM',care:'Lau khô sau khi đi mưa'},
 {key:'NHE-12',storeKey:'NHE',category:'Túi & phụ kiện',title:'Mũ lưỡi trai kaki màu be trung tính',price_vnd:169000,color:'Be nhạt',photos:['tan-colored-hat-on-monochrome-background'],material:'Vải kaki cotton 100%',dimensions:'Freesize có khóa chỉnh',care:'Giặt tay để giữ form lưỡi trai'},
];
function createPlan(){
 const products=DISTINCT_EXPANSION_ITEMS.map(item=>({...item,description:`${item.title} (${item.material}). Thiết kế thực tế, dễ phối hợp và phù hợp sử dụng hằng ngày.`}));
 return {dataset:DATASET,stores_new:4,products_new:products.length,orders_new:54,reviews_new:24,vouchers_new:24,products,mode:'PLAN_ONLY',financial:'Synthetic COD through the owned Delivery demo; no external carrier purchases or bank callbacks.'};
}
function variantsFor(p){return p.sizes?(p.colors??[p.color]).flatMap(color=>p.sizes.map(size=>({color,size}))):[{}];}
function options(argv){const result={apply:false,output:undefined};for(let i=0;i<argv.length;i++){if(argv[i]==='--apply')result.apply=true;else if(argv[i]==='--plan')continue;else if(argv[i]==='--output'){result.output=argv[++i];if(!result.output)throw Error('Missing output path');}else throw Error('Unknown option '+argv[i]);}return result;}
async function main(argv=process.argv.slice(2),env=process.env){
 const args=options(argv);
 const catalog=JSON.parse(fs.readFileSync(env.CURATED_CATALOG_FILE??path.join(__dirname,'../data/marketplace-catalog.json'),'utf8')),plan=createPlan(catalog);
 if(!args.apply){console.log(JSON.stringify({...plan,products:undefined},null,2));return;}
 if(env.NODE_ENV==='production'||env.DEMO_SEED_ALLOWED!=='1'||!env.SEED_PASSWORD)throw Error('Explicit non-production demo configuration required');
 const req=createRequire(path.resolve(env.PBL6_BACKEND_ROOT??process.cwd(),'package.json')),{Client}=req('pg'),bcrypt=req('bcryptjs'),bundle=req('./shared/src/contracts.runtime.generated.json');
 const file=args.output;
 const report={dataset:DATASET,status:'RUNNING',started_at:new Date().toISOString(),stores:[],products:[],orders:[],reviews:[],vouchers:[],rate_limit_waits:0,credentials_recorded:false,paid_provider_calls:0};
 const save=()=>{if(file){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(report,null,2));}};save();
 async function db(service,statement,values=[]){if(!env[service+'_DATABASE_URL'])throw Error('Missing '+service+' database');const c=new Client({connectionString:env[service+'_DATABASE_URL']});await c.connect();try{return (await c.query(statement,values)).rows;}finally{await c.end();}}
 const routes=Object.values(bundle.operations).filter(r=>!r.internal).sort((a,b)=>(a.route.match(/\{|:/g)?.length??0)-(b.route.match(/\{|:/g)?.length??0));
 const routeMatch=(template,value)=>new RegExp('^'+template.replace(/\{[^}]+\}|:[^/]+/g,'[^/]+')+'$').test(value);
 async function raw(route,actor,method='GET',body,key){
  const p=route.split('?')[0],op=routes.find(r=>r.method===method&&routeMatch(r.route,p));if(!op)throw Error('Unmapped '+method+' '+p);
  const base=env[op.service+'_API_URL']??`http://${op.service.toLowerCase()}:${{M1:3101,M2:3102,M3:3103,M4:3104}[op.service]}/api/v1`;
  await wait(70);
  const r=await fetch(base+route,{method,headers:{'Content-Type':'application/json',...(actor?.token?{Authorization:'Bearer '+actor.token}:{}),...(actor?.store?{'X-Store-Context':actor.store}:{}),...(key?{'Idempotency-Key':key}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
  return {status:r.status,value:await r.json().catch(()=>({})),retry:Number(r.headers.get('Retry-After'))};
 }
 async function api(route,actor,method='GET',body,key){for(let n=0;;n++){const r=await raw(route,actor,method,body,key);if(r.status===429&&r.value.code==='RATE_LIMITED'&&r.retry>0&&r.retry<=60&&n<3){report.rate_limit_waits++;save();await wait((r.retry+1)*1000);continue;}if(r.status>=400)throw Error(method+' '+route.split('?')[0]+': '+r.status+' '+r.value.code);return r.value;}}
 async function list(route,actor){const out=[];for(let page=1;;page++){const r=await api(route+(route.includes('?')?'&':'?')+'size=100&page='+page,actor);if(!Array.isArray(r.items))throw Error('Invalid list '+route);out.push(...r.items);if(!r.items.length||out.length>=r.total)return out;}}
 const issued=[];
 let deliveryCookie;
 async function delivery(route,method='GET',body){
  const operator=route.startsWith('/ops/');
  const r=await fetch(env.DELIVERY_API_URL+route,{method,headers:{'Content-Type':'application/json',...(operator?(deliveryCookie?{Cookie:deliveryCookie}:{}):{Authorization:'Bearer '+env.DELIVERY_API_KEY})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
  const value=await r.json();if(!r.ok)throw Error('Delivery '+method+' '+r.status+' '+value.code);
  if(route==='/ops/api/login')deliveryCookie=r.headers.get('set-cookie')?.split(';')[0];return value;
 }
 async function login(email){const value=await api('/auth/login',null,'POST',{email,password:env.SEED_PASSWORD,client_type:'MOBILE'}),actor={email,id:value.context.user_id,token:value.access_token,refresh:value.refresh_token,store:value.context.store_membership?.store_id};issued.push(actor);return actor;}
 try {
 const photos=[...new Set(plan.products.flatMap(p=>p.photos))];for(const photo of photos){const r=await fetch((env.DEMO_MEDIA_ORIGIN||'http://web:3000')+'/catalog/'+photo+'.webp',{method:'HEAD',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('Catalog image unavailable: '+photo);}
 const legacyEmails=['admin@pbl6.test','customer.a@pbl6.test','customer.b@pbl6.test','owner.a@pbl6.test','owner.b@pbl6.test'];
 const known=await db('M3','SELECT u.id,u.email,p.display_name,u.status FROM "user" u JOIN customer_profile p ON p.user_id=u.id WHERE u.email=ANY($1::text[])',[legacyEmails]);
 if(known.length!==5||known.some(r=>r.status!=='ACTIVE'||!r.display_name.startsWith('[DEMO] ')))throw Error('Expected synthetic demo identities not found');
 const beforeCart=await db('M2','SELECT i.id,md5(to_jsonb(i)::text) hash FROM cart_item i JOIN cart c ON c.id=i.cart_id WHERE c.customer_user_id=ANY($1::uuid[]) ORDER BY i.id',[known.map(r=>r.id)]);
 const oldTerminal=await db('M2',"SELECT o.id,md5(to_jsonb(o)::text) hash FROM \"order\" o WHERE status IN ('COMPLETED','CANCELLED','EXPIRED') ORDER BY id");
 const actors={},newPeople=[...storePlan.filter(s=>!s.existing).map(s=>({email:s.owner,name:'[DEMO] Chủ '+s.name})),...['Lê Thu Lan','Phạm Quốc Huy','Vũ Hà Trang','Đặng Hoàng Minh','Nguyễn Phương Thảo','Trần Anh Quân'].map((name,i)=>({email:'seed26.customer.'+(i+1)+'@pbl6.test',name:'[DEMO] '+name}))];
 const hash=await bcrypt.hash(env.SEED_PASSWORD,10);
 for(const p of newPeople){
  const existing=await db('M3','SELECT u.id,u.status,u.password_hash,p.display_name FROM "user" u JOIN customer_profile p ON p.user_id=u.id WHERE u.email=$1',[p.email]);
  if(existing.length){if(existing[0].id!==idFor('person:'+p.email)||existing[0].status!=='ACTIVE'||existing[0].display_name!==p.name||!await bcrypt.compare(env.SEED_PASSWORD,existing[0].password_hash))throw Error('Existing identity differs: '+p.email);continue;}
  const c=new Client({connectionString:env.M3_DATABASE_URL});await c.connect();try{await c.query('BEGIN');const role=(await c.query("SELECT id FROM role WHERE code='CUSTOMER' AND status='ACTIVE'")).rows[0];if(!role)throw Error('CUSTOMER role missing');const id=idFor('person:'+p.email);await c.query('INSERT INTO "user"(id,email,password_hash,status,email_verified_at,created_at,version) VALUES($1,$2,$3,$4,now(),now(),0)',[id,p.email,hash,'ACTIVE']);await c.query('INSERT INTO customer_profile(id,user_id,display_name,updated_at) VALUES($1,$2,$3,now())',[idFor('profile:'+p.email),id,p.name]);await c.query('INSERT INTO user_role(user_id,role_id,granted_at) VALUES($1,$2,now())',[id,role.id]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{await c.end();}
 }
 for(const email of [...legacyEmails,...newPeople.map(p=>p.email)])actors[email]=await login(email);
 const admin=actors['admin@pbl6.test'],buyers=['customer.a@pbl6.test','customer.b@pbl6.test',...newPeople.filter(p=>p.email.includes('.customer.')).map(p=>p.email)].map(email=>actors[email]);
 const address=name=>({recipient_name:name.replace('[DEMO] ',''),phone:'0900000000',line1:'123 Đường Mẫu, khu dân cư minh họa',ward:'Phường A',district:'Quận B',city:'Huế'});
 for(const buyer of buyers){const rows=await list('/me/addresses',buyer);buyer.address=rows[0]??await api('/me/addresses',buyer,'POST',{...address('[DEMO] Khách trải nghiệm'),is_default:true});}
 const stores={};
 for(const s of storePlan){let owner=actors[s.owner];
  if(!owner.store){if(s.existing)throw Error('Existing demo owner lost membership');let app=(await list('/me/store-applications',owner)).find(a=>a.proposed_name===s.name);if(!app)app=await api('/me/store-applications',owner,'POST',{proposed_name:s.name,contact:s.owner});if(app.status==='PENDING')await api('/admin/store-applications/'+app.id,admin,'PATCH',{expected_version:app.version,status:'APPROVED'});else if(app.status!=='APPROVED')throw Error('Store application changed');owner=actors[s.owner]=await login(s.owner);}
  let store=await api('/store',owner);if(store.name!==s.name)throw Error('Store name changed; refusing overwrite');
  if(!s.existing&&!store.description)store=await api('/store',owner,'PATCH',{expected_version:store.version,description:'Bộ sưu tập '+s.category.toLowerCase()+' cho sinh hoạt hằng ngày. Gian hàng mẫu của bản trải nghiệm PBL6.',shipping_fee_vnd:s.fee,return_address:address('[DEMO] '+s.name)});
  stores[s.key]={...s,id:store.id,owner};report.stores.push({key:s.key,id:store.id,name:s.name,existing:!!s.existing});save();
 }
 if(!env.DELIVERY_OPERATOR_PASSWORD||!env.DELIVERY_API_KEY||env.DELIVERY_API_URL!=='http://delivery:3110')throw Error('Owned internal Delivery demo configuration is required');
 await delivery('/ops/api/login','POST',{password:env.DELIVERY_OPERATOR_PASSWORD});
 const locations=(await api('/admin/shipping/locations',admin)).items;
 for(const s of storePlan){const store=stores[s.key];let pickup=locations.find(p=>p.store_id===store.id&&p.enabled);if(!pickup){if(s.existing||locations.some(p=>p.store_id===store.id))throw Error('Existing Store pickup is disabled; refusing overwrite');pickup=await api('/admin/shipping/platform/locations',admin,'POST',{id:idFor('pickup:'+s.key),store_id:store.id,name:'[DEMO] Kho '+s.name,address:address('[DEMO] Kho '+s.name),enabled:true,expected_version:0});locations.push(pickup);}if(pickup.provider!=='PLATFORM')throw Error('Refuse external carrier pickup');store.pickup=pickup.id;}
 async function advanceDelivery(order,target,store,buyer){
  let data=await api('/store/orders/'+order.id+'/shipping',store.owner),shipment=data.items.find(s=>s.leg==='OUTBOUND'&&s.status!=='CANCELLED');
  if(!shipment)shipment=await api('/store/orders/'+order.id+'/shipping',store.owner,'POST',{operation_id:idFor('shipment:'+order.id),expected_order_version:order.version,pickup_location_id:store.pickup,weight:800,length:25,width:20,height:12,note:'[DEMO] Kiện mẫu để trình diễn luồng giao nhận PBL6'});
  for(let n=0;!shipment.tracking_code&&n<100;n++){await wait(500);data=await api('/store/orders/'+order.id+'/shipping',store.owner);shipment=data.items.find(s=>s.id===shipment.id)||shipment;if(shipment.status==='CREATE_FAILED')throw Error('Demo parcel creation failed');}if(!shipment.tracking_code)throw Error('Delivery tracking reconciliation timed out');
  const reference='pbl6-'+shipment.id;let parcel=await delivery('/api/v1/parcels/'+encodeURIComponent(reference));
  async function action(kind,extra={}){parcel=await delivery('/ops/api/parcels/'+encodeURIComponent(reference)+'/actions','POST',{operation_id:idFor('delivery:'+order.id+':'+kind),expected_version:parcel.version,action:kind,note:'[DEMO] Thao tác giao nhận mẫu DX26',...extra});}
  if(!parcel.courier_name)await action('ASSIGN',{courier_name:'[DEMO] Shipper PBL6'});
  if(parcel.status==='READY_FOR_PICKUP')await action('PICK_UP');
  if(target==='COMPLETED'){
   if(['PICKED_UP','IN_TRANSIT'].includes(parcel.status))await action('OUT_FOR_DELIVERY');
   if(parcel.status==='OUT_FOR_DELIVERY')await action('DELIVER',{collected_vnd:parcel.cod_amount});
   if(parcel.status!=='DELIVERED')throw Error('Unexpected demo parcel state '+parcel.status);
   if(parcel.cod_amount>0&&!parcel.remitted_at)await action('REMIT_COD');
  }
  for(let n=0;n<120;n++){const current=await api('/me/orders/'+order.id,buyer);if(current.status===target)return current;await wait(500);}
  throw Error('Signed Delivery webhook did not reconcile order '+order.id);
 }
 const categories=await list('/categories',admin),oldTypes=await list('/product-types',admin),types={};
 for(const categoryName of catalog.categories){let category=categories.find(c=>c.name===categoryName);if(!category){category=await api('/admin/categories',admin,'POST',{name:categoryName});categories.push(category);}const name=categoryName+' · Bộ sưu tập 2026';let type=oldTypes.find(t=>t.name===name&&t.category_id===category.id);if(!type)type=await api('/admin/product-types',admin,'POST',{name,category_id:category.id});
  const defs=[{code:'color',name:'Màu',data_type:'STRING',required:true,variant_axis:categoryName==='Thời trang',allowed_values:[...new Set(plan.products.filter(p=>p.category===categoryName).flatMap(p=>p.colors??[p.color]))]},...(categoryName==='Thời trang'?[{code:'size',name:'Cỡ',data_type:'STRING',required:true,variant_axis:true,allowed_values:['S','M','L','XL']}]:[]),...['material','dimensions','care'].map((code,i)=>({code,name:['Chất liệu','Kích thước','Bảo quản'][i],data_type:'STRING',required:true,variant_axis:false}))];
  for(const def of defs)if(!(type.attribute_definitions??[]).some(d=>d.code===def.code))await api('/admin/attribute-definitions',admin,'POST',{product_type_id:type.id,...def});types[categoryName]=type.id;
 }
 const products=[];const origin=(env.DEMO_PUBLIC_ORIGIN||'https://demo.congnguyen.me').replace(/\/$/,'');
 for(const s of storePlan){const store=stores[s.key],owner=store.owner,old=await list('/store/products',owner);
  for(const item of plan.products.filter(p=>p.storeKey===s.key)){
   const prefix='DX26-'+item.key+'-',variantValues=variantsFor(item),values={color:item.color,material:item.material,dimensions:item.dimensions,care:item.care,...(item.sizes?{size:item.sizes[0]}:{})};let p=old.find(p=>p.variants?.some(v=>v.sku===prefix+'001'));
   if(!p){p=await api('/store/products',owner,'POST',{product_type_id:types[item.category],title:item.title,description:item.description+' Thuộc bộ sưu tập '+s.brand+' cho bản trải nghiệm PBL6.',status:'ACTIVE',attributes:values,variants:variantValues.map((v,i)=>({sku:prefix+String(i+1).padStart(3,'0'),price_vnd:item.price_vnd+(v.size==='XL'?10000:0),variant_values:v,is_default:i===0}))});old.push(p);}
   if(p.title!==item.title||p.status!=='ACTIVE'||p.variants.length!==variantValues.length||p.variants.some(v=>!v.sku.startsWith(prefix)))throw Error('Existing expansion product was modified: '+item.key);
   const inventory=await list('/store/inventory?product_id='+p.id,owner),n=plan.products.indexOf(item);
   for(const [i,v] of p.variants.entries()){const row=inventory.find(r=>r.variant_id===v.id);if(!row)throw Error('Inventory missing');const qty=n%11===10?0:n%9===8&&i===0?1:30+(n%5)*5;if(row.version===0&&qty)await api('/store/inventory/adjustments',owner,'POST',{variant_id:v.id,delta_quantity:qty,expected_version:0,operation_id:idFor('stock:'+v.id),reason:'[DEMO] Tồn đầu '+DATASET});}
   const images=[];if(item.colors){for(const v of p.variants)images.push({image_url:origin+'/catalog/'+item.photos[item.colors.indexOf(v.variant_values.color)]+'.webp',variant_id:v.id,position:item.colors.indexOf(v.variant_values.color)});}else for(const [i,photo] of item.photos.entries())images.push({image_url:origin+'/catalog/'+photo+'.webp',position:i});
   for(const image of images)if(!(p.images??[]).some(i=>i.image_url===image.image_url&&(i.variant_id??null)===(image.variant_id??null)))await api('/store/products/'+p.id+'/images',owner,'POST',image);
   p=await api('/store/products/'+p.id,owner);products.push({...item,...p,key:item.key,storeKey:s.key});report.products.push({key:item.key,id:p.id,store_id:store.id,title:p.title,variants:p.variants.map(v=>v.id),images:p.images.length});save();if(products.length%8===0)console.log('Catalog '+products.length+'/'+plan.products.length);
  }
 }
 const start=new Date(Date.now()-86400000).toISOString(),end=new Date(Date.now()+90*86400000).toISOString();
 async function voucher(route,owner,input,paused=false){let v=(await list(route,owner)).find(v=>v.code===input.code);if(!v)v=await api(route,owner,'POST',input);if(paused&&v.status==='ACTIVE')v=await api(route+'/'+v.id,owner,'PATCH',{expected_version:v.version,status:'STOPPED'});report.vouchers.push({id:v.id,code:v.code,scope:v.scope,status:v.status});save();return v;}
 for(const s of storePlan){const owner=stores[s.key].owner;for(const [suffix,type,value,min,max] of [['10K','FIXED',10000,100000,null],['10P','PERCENT',10,200000,50000],['30K','FIXED',30000,500000,null]])await voucher('/store/vouchers',owner,{scope:'STORE',code:s.key+'26-'+suffix,discount_type:type,discount_value:value,min_goods_vnd:min,...(max?{max_discount_vnd:max}:{}),starts_at:start,ends_at:end,usage_limit:300,per_customer_limit:20});if(s.existing)await voucher('/store/vouchers',owner,{scope:'STORE',code:s.key+'26-TAMDUNG',discount_type:'FIXED',discount_value:15000,min_goods_vnd:200000,starts_at:start,ends_at:end,usage_limit:100,per_customer_limit:5},true);}
 for(const [code,type,value,min,max,from,to] of [['PBL6DEMO20','FIXED',20000,250000,null,start,end],['PBL6DEMO5','PERCENT',5,300000,30000,start,end],['PBL6SAPTOI','FIXED',25000,300000,null,new Date(Date.now()+5*86400000).toISOString(),end],['PBL6HETHAN','FIXED',15000,200000,null,new Date(Date.now()-10*86400000).toISOString(),new Date(Date.now()-86400000).toISOString()]])await voucher('/admin/vouchers',admin,{scope:'PLATFORM',code,discount_type:type,discount_value:value,min_goods_vnd:min,...(max?{max_discount_vnd:max}:{}),starts_at:from,ends_at:to,usage_limit:500,per_customer_limit:20});
 for(const [si,s] of storePlan.entries())for(const [j,target] of targets.entries()){
  const buyer=buyers[(si*3+j)%buyers.length],store=stores[s.key],key=idFor('order:'+s.key+':'+j),previous=(await db('M2','SELECT phase,response_json FROM checkout_attempt WHERE customer_user_id=$1 AND key=$2',[buyer.id,key]))[0];let batch;
  if(previous){if(previous.phase!=='COMMITTED'||!previous.response_json?.orders)throw Error('Prior checkout unresolved: '+key);batch=previous.response_json;}
  else{
   const own=products.filter(p=>p.storeKey===s.key);let chosen,quantity=1+j%3;
   for(let k=0;k<own.length;k++){const p=await api('/products/'+own[(j+k)%own.length].id,buyer),v=p.variants.find(v=>v.available_quantity>=quantity);if(v){chosen={p,v};break;}}if(!chosen)throw Error('No stock for planned order');
   const goods=chosen.v.price_vnd*quantity,input={source:'BUY_NOW',buy_now:{product_id:chosen.p.id,variant_id:chosen.v.id,quantity},address_id:buyer.address.id,payment_methods:{[store.id]:'COD'},...(goods>=100000&&j%3===0?{store_vouchers:{[store.id]:s.key+'26-10K'}}:{}),...(goods>=250000&&j%4===0?{platform_voucher_code:'PBL6DEMO20'}:{})};
   const quote=await api('/checkout/quotes',buyer,'POST',input);if((quote.stores??[]).some(s=>s.shipping_mode==='GHN'))throw Error('Refuse external carrier checkout');const command={...input,quote_id:quote.quote_id,expected_payable_total_vnd:quote.payable_total_vnd};
   for(let n=0;;n++){batch=await api('/orders/batches',buyer,'POST',command,key);if(batch.orders)break;if(batch.code!=='ORDER_RECOVERY_PENDING'||n>=25)throw Error('Unresolved new checkout: '+key);await wait(1000);}
  }
  if(batch.orders.length!==1)throw Error('Unexpected Store split');const orderId=batch.orders[0].id;let order=await api('/me/orders/'+orderId,buyer);
  for(let n=0;['PREPARING','RECOVERING'].includes(order.status)&&n<60;n++){await wait(350);order=await api('/me/orders/'+orderId,buyer);}if(['PREPARING','RECOVERING'].includes(order.status))throw Error('Order reconciliation timed out');
  if(target==='CANCELLED'&&order.status==='PENDING')await api('/me/orders/'+orderId+'/cancel',buyer,'POST',{expected_version:order.version,reason:'[DEMO] Đổi kế hoạch mua trước khi giao'});
  else{const sequence=['PENDING','CONFIRMED','PROCESSING','SHIPPED','COMPLETED'];while(sequence.indexOf(order.status)>=0&&sequence.indexOf(order.status)<sequence.indexOf(target)){const next=sequence[sequence.indexOf(order.status)+1];if(['SHIPPED','COMPLETED'].includes(next)&&order.shipping_mode==='PLATFORM'){order=await advanceDelivery(order,target,store,buyer);continue;}if(next==='COMPLETED'&&order.payment_status!=='SUCCEEDED'){if(order.shipping_mode&&!['LEGACY_MANUAL'].includes(order.shipping_mode))throw Error('Refuse non-manual delivery');await api('/store/orders/'+orderId+'/cod-collection',store.owner,'POST',{expected_version:order.version,amount_collected_vnd:order.amounts.payable_vnd});order=await api('/me/orders/'+orderId,buyer);}await api('/store/orders/'+orderId+'/status',store.owner,'PATCH',{expected_version:order.version,to_status:next});order=await api('/me/orders/'+orderId,buyer);}}
  order=await api('/me/orders/'+orderId,buyer);if(order.status!==target)throw Error('Existing expansion order changed: '+orderId);report.orders.push({id:orderId,customer_user_id:buyer.id,store_id:store.id,status:order.status,payment_method:order.payment_method,payable_vnd:order.amounts.payable_vnd,attempt_key:key});save();
  if(target==='COMPLETED'){const item=order.items[0],old=(await list('/me/reviews',buyer)).find(r=>r.order_item_id===item.id),rating=[5,4,5,3][j-4];let review=old;if(!review)review=await api('/me/reviews',buyer,'POST',{order_item_id:item.id,rating,body:'[DEMO] '+['Mẫu nhận đúng mô tả, màu sắc dễ phối và dùng hằng ngày khá tiện.','Đóng gói gọn, sản phẩm vừa nhu cầu. Thông tin kích thước dễ đối chiếu.','Trải nghiệm tốt, hình và thông tin phân loại giúp chọn mẫu nhanh.','Sản phẩm đúng mẫu đặt; phần đóng gói có thể chắc chắn hơn.'][j-4]});report.reviews.push({id:review.id,product_id:review.product_id,order_item_id:item.id,rating:review.rating});save();}
  if(report.orders.length%9===0)console.log('Orders '+report.orders.length+'/54; reviews '+report.reviews.length+'/24');
 }
 const variantIds=report.products.flatMap(p=>p.variants),balances=await db('M1',`SELECT count(*)::int AS mismatches FROM inventory i LEFT JOIN (SELECT inventory_id,sum(delta_quantity) quantity,sum(delta_reserved) reserved FROM stock_movement GROUP BY inventory_id)m ON m.inventory_id=i.id WHERE i.variant_id=ANY($1::uuid[]) AND (i.quantity<>coalesce(m.quantity,0) OR i.reserved_quantity<>coalesce(m.reserved,0))`,[variantIds]);
 const afterCart=await db('M2','SELECT i.id,md5(to_jsonb(i)::text) hash FROM cart_item i JOIN cart c ON c.id=i.cart_id WHERE c.customer_user_id=ANY($1::uuid[]) ORDER BY i.id',[known.map(r=>r.id)]);if(JSON.stringify(beforeCart)!==JSON.stringify(afterCart))throw Error('Existing demo carts changed during seed; inspect concurrent work');
 const terminalAfter=await db('M2','SELECT o.id,md5(to_jsonb(o)::text) hash FROM "order" o WHERE id=ANY($1::uuid[]) ORDER BY id',[oldTerminal.map(o=>o.id)]);if(JSON.stringify(oldTerminal)!==JSON.stringify(terminalAfter))throw Error('Prior terminal orders changed during seed; inspect concurrent work');
 const shipments=await db('M2','SELECT id,order_id,tracking_code,status,provider FROM shipping_shipment WHERE order_id=ANY($1::uuid[]) ORDER BY order_id',[report.orders.map(o=>o.id)]);report.shipments=shipments;
 const codEvidence=await db('M2','SELECT count(*)::int AS n FROM shipping_cod_evidence WHERE shipment_id=ANY($1::uuid[])',[shipments.map(s=>s.id)]);
 const verification={shipments:shipments.length,delivery_cod_evidence:codEvidence[0].n,products:report.products.length,variants:variantIds.length,images:report.products.reduce((n,p)=>n+p.images,0),stores_new:report.stores.filter(s=>!s.existing).length,orders:report.orders.length,reviews:report.reviews.length,vouchers:report.vouchers.length,inventory_ledger_mismatches:balances[0].mismatches,saved_carts_preserved:true,prior_terminal_orders_preserved:true,order_statuses:Object.fromEntries([...new Set(targets)].map(status=>[status,report.orders.filter(o=>o.status===status).length]))};
 if(verification.products!==64||verification.orders!==54||verification.reviews!==24||verification.vouchers!==24||verification.shipments!==30||verification.delivery_cod_evidence!==24||verification.inventory_ledger_mismatches)throw Error('Expansion verification mismatch');report.verification=verification;report.status='PASS';report.finished_at=new Date().toISOString();save();console.log(JSON.stringify({status:'PASS',...verification}));
 } finally {if(deliveryCookie)try{await delivery('/ops/api/logout','POST',{});}catch{}for(const actor of issued)try{await api('/auth/logout',actor,'POST',{refresh_token:actor.refresh});}catch{report.session_cleanup_warning=true;}save();}
}
module.exports={createPlan,variantsFor,idFor,storePlan,targets,options};
if(require.main===module)main().catch(e=>{console.error('Expansion seed stopped: '+e.message);process.exitCode=1});
