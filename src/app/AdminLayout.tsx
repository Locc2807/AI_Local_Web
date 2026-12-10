import { Layout, Menu, Typography } from 'antd';
import { RobotOutlined, UserOutlined } from '@ant-design/icons';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';

const { Sider, Header, Content } = Layout;

// Một danh sách duy nhất để sinh menu, tránh lệch với route.
const NAV_ITEMS = [
  { key: '/patients', label: 'Hồ sơ cá nhân', icon: <UserOutlined /> },
  { key: '/ai-settings', label: 'Cài đặt AI', icon: <RobotOutlined /> },
] as const;

export function AdminLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const selected = NAV_ITEMS.find((i) => pathname.startsWith(i.key));

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider theme="light" width={220} style={{ borderRight: '1px solid rgba(5,5,5,0.06)' }}>
        <div style={{ padding: '16px 20px' }}>
          <Typography.Text strong style={{ fontSize: 16 }}>
            365 Medihome
          </Typography.Text>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Demo AI Local
            </Typography.Text>
          </div>
        </div>
        <Menu
          mode="inline"
          selectedKeys={selected ? [selected.key] : []}
          items={NAV_ITEMS.map((i) => ({
            key: i.key,
            icon: i.icon,
            label: <Link to={i.key}>{i.label}</Link>,
          }))}
        />
      </Sider>
      <Layout>
        <Header
          style={{
            background: '#fff',
            borderBottom: '1px solid rgba(5,5,5,0.06)',
            padding: '0 24px',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Typography.Title level={4} style={{ margin: 0 }}>
            {selected?.label ?? '365 Medihome'}
          </Typography.Title>
        </Header>
        <Content style={{ padding: 24 }}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}
