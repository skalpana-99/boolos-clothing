# Questions for the ERP team

Open questions this shop needs answered on the ERP side. The template's shared list is `ISSUES-FOR-ERP-TEAM.md` in the
connector repo (kept by the site-factory session); these are copied there.

| # | Question | Why it matters here | Raised |
|---|---|---|---|
| 1 | Order confirmation and receipt emails: please set them up as ERPNext Notifications on the ERP side. | **Decided (DC, 3 Nov):** order and receipt emails come from ERPNext Notifications, configured in the ERP. The shop builds no order emails; Strapi holds website content only. Account emails (confirm email, set password, sign-in link, "you already have an account") stay on the shop side for now. | DC, 4 Nov; decided 3 Nov |
| 2 | Can the ERP order carry a billing address (`bill_to`)? | Every shopper now gives one at checkout (DC, 4 Nov); the shop sends it, the order has no field for it. | DC, 4 Nov (DC checking) |
| 3 | Can the ERP order carry the payment method (card, Koko, Mintpay)? | DC wants it recorded on the order. | DC, 4 Nov (DC raising it) |
| 4 | Does PAYable need the shopper's email, or can it be optional at checkout? | The design had email optional; the shop requires it until this is known. | DC, 4 Nov |
| 5 | A staging ERP with PAYable (os_ipg) set up, for end-to-end payment tests. | Payments end in `erp_refused` on the local test ERP. | DC asking engineering, 4 Nov |
