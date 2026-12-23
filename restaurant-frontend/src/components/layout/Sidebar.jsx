
import { NavLink } from "react-router-dom";
import { useSelector } from "react-redux";
import RestoraBrandIcon from "../common/RestoraBrandIcon";
import {
  LayoutDashboard,
  Users,
  UserCheck,
  Armchair,
  Tags,
  Utensils,
  FileUp,
  Settings,
  X,
  ChefHat,
  ClipboardList,
  ReceiptText,
} from "lucide-react";

const navigation = [
  {
    label: "OVERVIEW",
    items: [
      {
        name: "Dashboard",
        path: "/dashboard",
        icon: LayoutDashboard,
        roles: ["OWNER", "MANAGER"],
      },
    ],
  },
  {
    label: "MANAGEMENT",
    items: [
      {
        name: "Employees",
        path: "/employees",
        icon: Users,
        roles: ["OWNER", "MANAGER"],
      },
      {
        name: "Waiters",
        path: "/waiters",
        icon: UserCheck,
        roles: ["OWNER", "MANAGER"],
      },
      {
        name: "Tables",
        path: "/tables",
        icon: Armchair,
        roles: ["OWNER", "MANAGER", "WAITER"],
      },
    ],
  },
  {
    label: "MENU MANAGEMENT",
    items: [
      {
        name: "Categories",
        path: "/menu/categories",
        icon: Tags,
        roles: ["OWNER", "MANAGER"],
      },
      {
        name: "Menu Items",
        path: "/menu/items",
        icon: Utensils,
        roles: ["OWNER", "MANAGER"],
      },
      {
        name: "Import Menu",
        path: "/menu/import",
        icon: FileUp,
        roles: ["OWNER", "MANAGER"],
      },
    ],
  },
  {
    label: "KITCHEN OPERATIONS",
    items: [
      {
        name: "Kitchen Display",
        path: "/kitchen",
        icon: ChefHat,
        roles: ["MANAGER", "KITCHEN_STAFF"],
      },
    ],
  },
  {
    label: "WAITER OPERATIONS",
    items: [
      {
        name: "My Orders",
        path: "/waiter/orders",
        icon: ClipboardList,
        roles: ["WAITER"],
      },
    ],
  },
  {
    label: "CASHIER OPERATIONS",
    items: [
      {
        name: "Cashier",
        path: "/cashier",
        icon: ReceiptText,
        roles: ["OWNER", "MANAGER", "CASHIER"],
      },
    ],
  },
  {
    label: "PREFERENCES",
    items: [
      {
        name: "Settings",
        path: "/settings",
        icon: Settings,
        roles: ["OWNER"],
      },
    ],
  },
];

function Sidebar({ isOpen, onClose }) {
  const membership = useSelector((state) => state.auth.membership);

  const role = membership?.role?.name;

  return (
    <aside className={`sidebar ${isOpen ? "sidebar-open" : ""}`}>
      <div className="brand">
        <RestoraBrandIcon className="brand-icon" />

        <div>
          <h2>Restora</h2>
          <span>Restaurant Management</span>
        </div>

        <button
          className="sidebar-close"
          onClick={onClose}
          aria-label="Close navigation"
        >
          <X size={20} />
        </button>
      </div>

      <nav className="sidebar-navigation">
        {navigation.map((section) => {
          const visibleItems = section.items.filter((item) =>
            item.roles.includes(role),
          );

          if (visibleItems.length === 0) return null;

          return (
            <div className="nav-section" key={section.label}>
              <p className="nav-section-label">{section.label}</p>

              {visibleItems.map((item) => {
                const Icon = item.icon;

                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    end
                    onClick={onClose}
                    className={({ isActive }) =>
                      `nav-link ${isActive ? "active" : ""}`
                    }
                  >
                    <Icon size={18} strokeWidth={1.8} />
                    <span>{item.name}</span>
                  </NavLink>
                );
              })}
            </div>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <span>RESTORA</span>
        <span>Version 1.0.0</span>
      </div>
    </aside>
  );
}

export default Sidebar;
