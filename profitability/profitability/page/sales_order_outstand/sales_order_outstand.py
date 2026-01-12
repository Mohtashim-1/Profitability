import frappe
from frappe.utils import flt, getdate, nowdate


@frappe.whitelist()
def get_sales_order_outstanding(
	company=None, from_date=None, to_date=None, customer=None, sales_order=None
):
	conditions = ["so.docstatus = 1", "COALESCE(so.per_billed, 0) < 100"]
	values = {}

	if company:
		conditions.append("so.company = %(company)s")
		values["company"] = company

	if from_date:
		conditions.append("so.transaction_date >= %(from_date)s")
		values["from_date"] = from_date

	if to_date:
		conditions.append("so.transaction_date <= %(to_date)s")
		values["to_date"] = to_date

	if customer:
		conditions.append("so.customer = %(customer)s")
		values["customer"] = customer

	if sales_order:
		conditions.append("so.name = %(sales_order)s")
		values["sales_order"] = sales_order

	condition_sql = " AND ".join(conditions)

	rows = frappe.db.sql(
		f"""
		SELECT
			so.name AS sales_order,
			so.customer,
			so.transaction_date,
			so.project,
			so.base_grand_total AS so_amount,
			COALESCE(so.per_billed, 0) AS per_billed,
			(so.base_grand_total * (COALESCE(so.per_billed, 0) / 100)) AS billed_amount,
			(so.base_grand_total - (so.base_grand_total * (COALESCE(so.per_billed, 0) / 100)))
				AS outstanding_amount
		FROM `tabSales Order` so
		WHERE {condition_sql}
		ORDER BY so.transaction_date DESC, so.name DESC
		LIMIT 500
		""",
		values,
		as_dict=True,
	)

	table_rows = []
	summary = {"count": 0, "so_amount": 0, "billed_amount": 0, "outstanding_amount": 0}
	age_ref_date = getdate(to_date) if to_date else getdate(nowdate())

	for row in rows:
		so_amount = flt(row.so_amount)
		billed_amount = flt(row.billed_amount)
		outstanding_amount = flt(row.outstanding_amount)

		if outstanding_amount <= 0:
			continue

		row.so_amount = so_amount
		row.billed_amount = billed_amount
		row.outstanding_amount = outstanding_amount
		row.per_billed = flt(row.per_billed)
		row.aging_days = (age_ref_date - getdate(row.transaction_date)).days

		table_rows.append(row)
		summary["count"] += 1
		summary["so_amount"] += so_amount
		summary["billed_amount"] += billed_amount
		summary["outstanding_amount"] += outstanding_amount

	currency = None
	if company:
		currency = frappe.db.get_value("Company", company, "default_currency")
	if not currency:
		currency = frappe.defaults.get_global_default("currency")

	return {"rows": table_rows, "summary": summary, "currency": currency}
