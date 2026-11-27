/** Order and order-item statuses, plus the rules for moving between them. */
const ORDER_STATUS = {
    PENDING: "PENDING",
    SHIPPED: "SHIPPED",
    OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY",
    DELIVERED: "DELIVERED",
    CANCELLED: "CANCELLED",
    RETURN_REQUESTED: "RETURN_REQUESTED", // legacy: whole-order return (new returns are tracked per item, see helpers/orderItems.js)
    RETURNED: "RETURNED", // every delivered unit was returned and approved
};

const ITEM_STATUS = { ACTIVE: "ACTIVE", CANCELLED: "CANCELLED" };

const STATUS_LABELS = {
    PENDING: "Pending",
    SHIPPED: "Shipped",
    OUT_FOR_DELIVERY: "Out for delivery",
    DELIVERED: "Delivered",
    CANCELLED: "Cancelled",
    RETURN_REQUESTED: "Return requested",
    RETURNED: "Returned",
};

// The five statuses an admin can choose between (return requests are raised by customers).
const ADMIN_STATUSES = ["PENDING", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"];

// Forward-only flow; an order can be cancelled until it is delivered.
const FLOW = ["PENDING", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED"];

// Customers may cancel an order / an item only before it goes out for delivery.
const CUSTOMER_CANCELLABLE = ["PENDING", "SHIPPED"];

// Statuses an order can still be cancelled from (by the admin).
const ADMIN_CANCELLABLE = ["PENDING", "SHIPPED", "OUT_FOR_DELIVERY"];

const canAdminChange = (from, to) => {
    if (from === to) return false;
    if (["CANCELLED", "DELIVERED", "RETURN_REQUESTED", "RETURNED"].includes(from)) return false;
    if (to === "CANCELLED") return true;
    return FLOW.indexOf(to) > FLOW.indexOf(from);
};

module.exports = { ORDER_STATUS, ITEM_STATUS, STATUS_LABELS, ADMIN_STATUSES, CUSTOMER_CANCELLABLE, ADMIN_CANCELLABLE, canAdminChange };
