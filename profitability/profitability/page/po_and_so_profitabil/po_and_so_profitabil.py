import frappe
from frappe.utils import flt


@frappe.whitelist()
def get_po_so_profitability(company=None, from_date=None, to_date=None, sales_order=None, customer=None):
	so_conditions = ["so.docstatus = 1"]
	po_conditions = ["po.docstatus = 1", "poi.sales_order is not null"]
	values = {}

	if company:
		so_conditions.append("so.company = %(company)s")
		po_conditions.append("po.company = %(company)s")
		values["company"] = company

	if sales_order:
		so_conditions.append("so.name = %(sales_order)s")
		po_conditions.append("poi.sales_order = %(sales_order)s")
		values["sales_order"] = sales_order

	if customer:
		so_conditions.append("so.customer = %(customer)s")
		po_conditions.append("so.customer = %(customer)s")
		values["customer"] = customer

	if from_date and not sales_order:
		so_conditions.append("so.transaction_date >= %(from_date)s")
		po_conditions.append("po.transaction_date >= %(from_date)s")
		values["from_date"] = from_date

	if to_date and not sales_order:
		so_conditions.append("so.transaction_date <= %(to_date)s")
		po_conditions.append("po.transaction_date <= %(to_date)s")
		values["to_date"] = to_date

	so_condition_sql = " AND ".join(so_conditions)
	po_condition_sql = " AND ".join(po_conditions)

	so_rows = frappe.db.sql(
		f"""
		SELECT
			so.name,
			so.customer,
			so.transaction_date,
			so.base_grand_total AS so_amount
		FROM `tabSales Order` so
		WHERE {so_condition_sql}
		ORDER BY so.transaction_date DESC
		LIMIT 200
		""",
		values,
		as_dict=True,
	)

	po_rows = frappe.db.sql(
		f"""
		SELECT
			poi.sales_order,
			COUNT(DISTINCT po.name) AS po_count,
			SUM(poi.base_net_amount) AS po_amount
		FROM `tabPurchase Order Item` poi
		INNER JOIN `tabPurchase Order` po ON po.name = poi.parent
		LEFT JOIN `tabSales Order` so ON so.name = poi.sales_order
		WHERE {po_condition_sql}
		GROUP BY poi.sales_order
		""",
		values,
		as_dict=True,
	)

	po_map = {row.sales_order: row for row in po_rows}

	table_rows = []
	total_so_amount = 0
	total_po_amount = 0
	total_po_count = 0

	for row in so_rows:
		po_row = po_map.get(row.name, {})
		po_amount = flt(po_row.get("po_amount"))
		po_count = int(po_row.get("po_count") or 0)
		so_amount = flt(row.so_amount)
		gross_profit = so_amount - po_amount
		expense_ratio = (po_amount / so_amount) if so_amount else 0

		table_rows.append(
			{
				"sales_order": row.name,
				"customer": row.customer,
				"so_amount": so_amount,
				"po_count": po_count,
				"po_amount": po_amount,
				"gross_profit": gross_profit,
				"expense_ratio": expense_ratio,
			}
		)

		total_so_amount += so_amount
		total_po_amount += po_amount
		total_po_count += po_count

	total_so_count = len(so_rows)
	so_with_po_count = len(po_map)
	so_without_po_count = max(total_so_count - so_with_po_count, 0)

	distinct_po_count = frappe.db.sql(
		f"""
		SELECT COUNT(DISTINCT po.name) AS po_count
		FROM `tabPurchase Order Item` poi
		INNER JOIN `tabPurchase Order` po ON po.name = poi.parent
		LEFT JOIN `tabSales Order` so ON so.name = poi.sales_order
		WHERE {po_condition_sql}
		""",
		values,
		as_dict=True,
	)
	distinct_po_count = int(distinct_po_count[0].po_count or 0) if distinct_po_count else 0

	monthly_so = frappe.db.sql(
		f"""
		SELECT
			DATE_FORMAT(so.transaction_date, '%%Y-%%m') AS month,
			SUM(so.base_grand_total) AS so_amount
		FROM `tabSales Order` so
		WHERE {so_condition_sql}
		GROUP BY month
		ORDER BY month
		""",
		values,
		as_dict=True,
	)

	monthly_po = frappe.db.sql(
		f"""
		SELECT
			DATE_FORMAT(po.transaction_date, '%%Y-%%m') AS month,
			SUM(poi.base_net_amount) AS po_amount
		FROM `tabPurchase Order Item` poi
		INNER JOIN `tabPurchase Order` po ON po.name = poi.parent
		LEFT JOIN `tabSales Order` so ON so.name = poi.sales_order
		WHERE {po_condition_sql}
		GROUP BY month
		ORDER BY month
		""",
		values,
		as_dict=True,
	)

	month_map = {}
	for row in monthly_so:
		month_map[row.month] = {
			"month": row.month,
			"so_amount": flt(row.so_amount),
			"po_amount": 0,
		}

	for row in monthly_po:
		month_entry = month_map.setdefault(
			row.month, {"month": row.month, "so_amount": 0, "po_amount": 0}
		)
		month_entry["po_amount"] = flt(row.po_amount)

	monthly_trend = []
	for key in sorted(month_map.keys()):
		entry = month_map[key]
		entry["gross_profit"] = flt(entry["so_amount"]) - flt(entry["po_amount"])
		monthly_trend.append(entry)

	top_suppliers = frappe.db.sql(
		f"""
		SELECT
			po.supplier AS supplier,
			SUM(poi.base_net_amount) AS po_amount
		FROM `tabPurchase Order Item` poi
		INNER JOIN `tabPurchase Order` po ON po.name = poi.parent
		LEFT JOIN `tabSales Order` so ON so.name = poi.sales_order
		WHERE {po_condition_sql}
		GROUP BY po.supplier
		ORDER BY po_amount DESC
		LIMIT 10
		""",
		values,
		as_dict=True,
	)

	customer_so_rows = frappe.db.sql(
		f"""
		SELECT
			so.customer AS customer,
			SUM(so.base_grand_total) AS so_amount
		FROM `tabSales Order` so
		WHERE {so_condition_sql}
		GROUP BY so.customer
		""",
		values,
		as_dict=True,
	)

	customer_po_rows = frappe.db.sql(
		f"""
		SELECT
			so.customer AS customer,
			SUM(poi.base_net_amount) AS po_amount
		FROM `tabPurchase Order Item` poi
		INNER JOIN `tabPurchase Order` po ON po.name = poi.parent
		INNER JOIN `tabSales Order` so ON so.name = poi.sales_order
		WHERE {po_condition_sql}
		GROUP BY so.customer
		""",
		values,
		as_dict=True,
	)

	customer_map = {
		row.customer: {"customer": row.customer, "so_amount": flt(row.so_amount), "po_amount": 0}
		for row in customer_so_rows
	}
	for row in customer_po_rows:
		entry = customer_map.setdefault(
			row.customer, {"customer": row.customer, "so_amount": 0, "po_amount": 0}
		)
		entry["po_amount"] = flt(row.po_amount)

	customer_summary = sorted(
		customer_map.values(), key=lambda item: item["so_amount"], reverse=True
	)[:10]

	expense_buckets = [
		{"label": "0-25%", "count": 0},
		{"label": "25-50%", "count": 0},
		{"label": "50-75%", "count": 0},
		{"label": "75-100%", "count": 0},
		{"label": "100%+", "count": 0},
	]

	for row in table_rows:
		ratio = flt(row.get("expense_ratio")) * 100
		if ratio < 25:
			expense_buckets[0]["count"] += 1
		elif ratio < 50:
			expense_buckets[1]["count"] += 1
		elif ratio < 75:
			expense_buckets[2]["count"] += 1
		elif ratio < 100:
			expense_buckets[3]["count"] += 1
		else:
			expense_buckets[4]["count"] += 1

	currency = None
	if company:
		currency = frappe.db.get_value("Company", company, "default_currency")
	if not currency:
		currency = frappe.defaults.get_global_default("currency")

	return {
		"summary": {
			"so_count": total_so_count,
			"so_amount": total_so_amount,
			"po_count": distinct_po_count,
			"po_amount": total_po_amount,
			"gross_profit": total_so_amount - total_po_amount,
			"expense_ratio": (total_po_amount / total_so_amount) if total_so_amount else 0,
			"po_per_so": (distinct_po_count / total_so_count) if total_so_count else 0,
			"so_with_po_count": so_with_po_count,
			"so_without_po_count": so_without_po_count,
		},
		"monthly_trend": monthly_trend,
		"top_suppliers": top_suppliers,
		"customer_summary": customer_summary,
		"expense_buckets": expense_buckets,
		"table_rows": table_rows,
		"currency": currency,
	}


@frappe.whitelist()
def get_top_suppliers_for_sales_order(sales_order=None, company=None):
	if not sales_order:
		return []

	conditions = ["po.docstatus = 1", "poi.sales_order = %(sales_order)s"]
	values = {"sales_order": sales_order}

	if company:
		conditions.append("po.company = %(company)s")
		values["company"] = company

	condition_sql = " AND ".join(conditions)

	top_suppliers = frappe.db.sql(
		f"""
		SELECT
			po.supplier AS supplier,
			SUM(poi.base_net_amount) AS po_amount
		FROM `tabPurchase Order Item` poi
		INNER JOIN `tabPurchase Order` po ON po.name = poi.parent
		WHERE {condition_sql}
		GROUP BY po.supplier
		ORDER BY po_amount DESC
		LIMIT 10
		""",
		values,
		as_dict=True,
	)

	return top_suppliers
