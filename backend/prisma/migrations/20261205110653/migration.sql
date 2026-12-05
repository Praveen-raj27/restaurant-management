DO $$
BEGIN
    IF to_regclass('"WaiterCall_restaurantId_waiterMembershipId_status_requestedAt_i"') IS NOT NULL
       AND to_regclass('"WaiterCall_restaurantId_waiterMembershipId_status_requested_idx"') IS NULL THEN
        ALTER INDEX "WaiterCall_restaurantId_waiterMembershipId_status_requestedAt_i"
            RENAME TO "WaiterCall_restaurantId_waiterMembershipId_status_requested_idx";
    END IF;
END
$$;
