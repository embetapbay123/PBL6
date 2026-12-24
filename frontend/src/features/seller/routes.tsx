import type {RouteObject} from 'react-router-dom';
import {lazy} from 'react';
import {Link} from 'react-router-dom';
import {ProtectedRoute} from '../../bootstrap/components';
const ProductEdit=lazy(()=>import('./ProductForm').then(module=>({default:module.ProductEditPage})));
const ProductCreatePage=lazy(()=>import('./ProductForm').then(module=>({default:module.ProductCreatePage})));
const StaffPage=lazy(()=>import('./StaffPage').then(module=>({default:module.StaffPage})));
const SellerProductList=lazy(()=>import('./ProductList').then(module=>({default:module.SellerProductList})));
const SellerOverview=lazy(()=>import('../../live/seller/SellerOverview').then(module=>({default:module.SellerOverview})));
const StoreSettings=lazy(()=>import('../../live/seller/StoreSettings').then(module=>({default:module.StoreSettings})));
const StorefrontPage=lazy(()=>import('./StorefrontPage').then(module=>({default:module.StorefrontPage})));
const StoreInventory=lazy(()=>import('../../live/seller/StoreInventory').then(module=>({default:module.StoreInventory})));
const StoreOrders=lazy(()=>import('../../live/seller/StoreOrders').then(module=>({default:module.StoreOrders})));
const StoreOrderDetail=lazy(()=>import('../../live/seller/StoreOrders').then(module=>({default:module.StoreOrderDetail})));
const MassShipPage=lazy(()=>import('./orders/MassShipPage').then(module=>({default:module.MassShipPage})));
const HandoverPage=lazy(()=>import('./orders/HandoverPage').then(module=>({default:module.HandoverPage})));
const ShippingSettingsPage=lazy(()=>import('./orders/ShippingSettingsPage').then(module=>({default:module.ShippingSettingsPage})));
const ShippingQueue=lazy(()=>import('../shipping/ShippingAdmin').then(module=>({default:module.ShippingQueue})));
const StoreReports=lazy(()=>import('../../live/seller/StoreReports').then(module=>({default:module.StoreReports})));
const VoucherPanel=lazy(()=>import('../../live/VoucherPanel').then(module=>({default:module.VoucherPanel})));
const MessagesPage=lazy(()=>import('../customer/MessagesPage').then(module=>({default:module.MessagesPage})));
const AfterSaleList=lazy(()=>import('../returns/AfterSaleList').then(module=>({default:module.AfterSaleList})));
const ReturnsPage=lazy(()=>import('../returns/ReturnsPage').then(module=>({default:module.ReturnsPage})));
const DeliveryReturnsPage=lazy(()=>import('../returns/DeliveryReturnsPage').then(module=>({default:module.DeliveryReturnsPage})));
const StoreAuditPage=lazy(()=>import('./StoreAuditPage').then(module=>({default:module.StoreAuditPage})));
export const sellerRoutes:RouteObject[]=[
  {path:'/seller',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><SellerOverview/></ProtectedRoute>},
  {path:'/seller/settings',element:<ProtectedRoute roles={['STORE_OWNER']}><StoreSettings/></ProtectedRoute>},
  {path:'/seller/storefront',element:<ProtectedRoute roles={['STORE_OWNER']}><StorefrontPage/></ProtectedRoute>},
  {path:'/seller/inventory',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><StoreInventory/></ProtectedRoute>},
  {path:'/seller/orders',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><StoreOrders/></ProtectedRoute>},
  {path:'/seller/orders/:id',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><StoreOrderDetail/></ProtectedRoute>},
  {path:'/seller/mass-ship',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><MassShipPage/></ProtectedRoute>},
  {path:'/seller/handover',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><HandoverPage/></ProtectedRoute>},
  {path:'/seller/shipping-settings',element:<ProtectedRoute roles={['STORE_OWNER']}><ShippingSettingsPage/></ProtectedRoute>},
  {path:'/seller/shipping',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><ShippingQueue/></ProtectedRoute>},
  {path:'/seller/messages/:id?',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><MessagesPage scope="STORE"/></ProtectedRoute>},
  {path:'/seller/delivery-returns',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><DeliveryReturnsPage/></ProtectedRoute>},
  {path:'/seller/after-sale',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><AfterSaleList group="all"/></ProtectedRoute>},
  {path:'/seller/returns',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><ReturnsPage scope="STORE"/></ProtectedRoute>},
  {path:'/seller/returns/:id',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><ReturnsPage scope="STORE"/></ProtectedRoute>},
  {path:'/seller/reports',element:<ProtectedRoute roles={['STORE_OWNER']}><StoreReports/></ProtectedRoute>},
  {path:'/seller/vouchers',element:<ProtectedRoute roles={['STORE_OWNER']}><VoucherPanel scope="STORE"/></ProtectedRoute>},
  {path:'/seller/products',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><SellerProductList/></ProtectedRoute>},
  {path:'/seller/products/new',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><ProductCreatePage/></ProtectedRoute>},
  {path:'/seller/products/:id/edit',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><ProductEdit/></ProtectedRoute>},
  {path:'/seller/audit',element:<ProtectedRoute roles={['STORE_OWNER']}><StoreAuditPage/></ProtectedRoute>},
  {path:'/seller/staff',element:<ProtectedRoute roles={['STORE_OWNER']}><StaffPage/></ProtectedRoute>},
  {path:'/seller/*',element:<ProtectedRoute roles={['SELLER','STORE_OWNER']}><section className="boot-card"><h1>Không tìm thấy trang</h1><p>Đường dẫn quản lý gian hàng không tồn tại.</p><Link className="ui-button ui-button-secondary" to="/seller">Về tổng quan gian hàng</Link></section></ProtectedRoute>}];
