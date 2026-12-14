import type { RouteObject } from 'react-router-dom';
import { lazy } from 'react';
import { Navigate } from 'react-router-dom';
import { MarketplaceHome } from './MarketplaceHome';
import { StorePage } from './StorePage';
import { FavoritesPage } from './FavoritesPage';
import { storeApplicationCustomerRoutes } from './StoreApplicationPage';
import { Link } from 'react-router-dom';
import { ProtectedRoute } from '../../bootstrap/components';
import { CustomerOrderHistoryLayout } from './CustomerOrderHistoryLayout';
const ProductDetail=lazy(()=>import('./ProductDetail').then(module=>({default:module.ProductDetail})));
const CartPage=lazy(()=>import('./CartPage').then(module=>({default:module.CartPage})));
const CheckoutPage=lazy(()=>import('./CheckoutPage').then(module=>({default:module.CheckoutPage})));
const PaymentPage=lazy(()=>import('./PaymentPage').then(module=>({default:module.PaymentPage})));
const ProfilePage=lazy(()=>import('./ProfilePage').then(module=>({default:module.ProfilePage})));
const AddressPage=lazy(()=>import('./AddressPage').then(module=>({default:module.AddressPage})));
const InvitationsPage=lazy(()=>import('./InvitationsPage').then(module=>({default:module.InvitationsPage})));
const OrderHistoryPage=lazy(()=>import('./OrderHistoryPage').then(module=>({default:module.OrderHistoryPage})));
const OrderDetailPage=lazy(()=>import('./OrderDetailPage').then(module=>({default:module.OrderDetailPage})));
const CustomerHubPage=lazy(()=>import('./CustomerHubPage').then(module=>({default:module.CustomerHubPage})));
const MessagesPage=lazy(()=>import('./MessagesPage').then(module=>({default:module.MessagesPage})));
const NotificationsPage=lazy(()=>import('./NotificationsPage').then(module=>({default:module.NotificationsPage})));
const ReturnsPage=lazy(()=>import('../returns/ReturnsPage').then(module=>({default:module.ReturnsPage})));
const OwnReviewsPage=lazy(()=>import('./OwnReviewsPage').then(module=>({default:module.OwnReviewsPage})));
const WalletPage=lazy(()=>import('./WalletPage').then(module=>({default:module.WalletPage})));

export const customerRoutes: RouteObject[] = [
  { path: '/', element: <MarketplaceHome /> },
  { path: '/products/:id', element: <ProductDetail /> },
  { path: '/stores/:id', element: <StorePage /> },
  { path: '/cart', element: <ProtectedRoute roles={['CUSTOMER']}><CartPage /></ProtectedRoute> },
  { path: '/customer/cart', element: <Navigate to="/cart" replace /> },
  { path: '/checkout', element: <ProtectedRoute roles={['CUSTOMER']}><CheckoutPage /></ProtectedRoute> },
  { path: '/orders/:id/pay', element: <ProtectedRoute roles={['CUSTOMER']}><PaymentPage /></ProtectedRoute> },
  { path: '/customer/profile', element: <ProtectedRoute><ProfilePage /></ProtectedRoute> },
  { path: '/customer/favorites', element: <ProtectedRoute roles={['CUSTOMER']}><FavoritesPage /></ProtectedRoute> },
  { path: '/customer/reviews', element: <ProtectedRoute roles={['CUSTOMER']}><OwnReviewsPage /></ProtectedRoute> },
  { path: '/customer/messages/:id?', element: <ProtectedRoute roles={['CUSTOMER']}><MessagesPage scope="CUSTOMER"/></ProtectedRoute> },
  { path: '/customer/notifications', element: <ProtectedRoute roles={['CUSTOMER']}><NotificationsPage/></ProtectedRoute> },
  { element: <ProtectedRoute roles={['CUSTOMER']}><CustomerOrderHistoryLayout /></ProtectedRoute>, children: [
    { path: '/customer/orders', element: <OrderHistoryPage /> },
    { path: '/customer/returns', element: <ReturnsPage scope="CUSTOMER" /> },
  ] },
  { path: '/customer/addresses', element: <ProtectedRoute roles={['CUSTOMER']}><AddressPage /></ProtectedRoute> },
  { path: '/customer/wallet', element: <ProtectedRoute roles={['CUSTOMER']}><WalletPage /></ProtectedRoute> },
  ...storeApplicationCustomerRoutes,
  { path: '/customer/invitations', element: <ProtectedRoute roles={['CUSTOMER']}><InvitationsPage /></ProtectedRoute> },
  { path: '/customer/settings', element: <ProtectedRoute roles={['CUSTOMER']}><CustomerHubPage /></ProtectedRoute> },
  {path:'/customer/orders/:id',element:<ProtectedRoute roles={['CUSTOMER']}><OrderDetailPage/></ProtectedRoute>},
  { path: '/customer/*', element: (
    <section className="boot-card">
      <h1>Không tìm thấy trang</h1>
      <Link to="/">Tiếp tục khám phá sản phẩm</Link>
    </section>
  ) },
];
