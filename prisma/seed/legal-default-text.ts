// Default (template) legal text for the three platform legal pages. Markdown, rendered by components/marketing/LegalDocumentView
// (## headings drive the table of contents; no raw HTML allowed). Standard template terms based on common SaaS market conventions.
// No operator placeholders remain: the operator is named AgroSphere and contact is via the website Contact page.
// Retention figures mirror lib/retention/sweep.ts; the sub-processor list mirrors the services actually used in the code.

export const LEGAL_TEMPLATE_DATE = "November 27, 2026";

const NOTE = (_what: string) => `*Last updated: ${LEGAL_TEMPLATE_DATE}.*

`;

export const TERMS_TEXT = `${NOTE("terms")}These Terms of Service (the "Terms") govern access to and use of AgroSphere, a multi-tenant commerce platform that lets sellers of agricultural inputs (such as agrochemicals, seeds and fertilizers) run an online storefront, take payments, manage orders and use optional AI features. The platform is operated by AgroSphere ("AgroSphere", "we", "us").

## 1. Acceptance of these Terms

By creating an account, submitting a tenant application, or otherwise using the platform, you agree to these Terms, our Privacy Policy and, for tenants, our Data Processing Agreement (DPA). If you accept on behalf of a business, you confirm that you are authorized to bind that business. If you do not agree, do not use the platform.

## 2. Definitions

- **Platform**: the AgroSphere software, websites, APIs and related services.
- **Tenant**: a business that has applied for and been approved to operate a storefront on the platform.
- **Tenant Owner and Staff**: the individuals a tenant authorizes to use its dashboard.
- **End Customer**: an individual who browses or buys from a tenant's storefront, including farmers.
- **Tenant Data**: data a tenant or its staff submit to the platform, including catalog, pricing, documents and End Customer data.
- **AI Features**: the AI chatbot and image-based crop diagnosis and product recommendation features.
- **Order Form / Plan**: the subscription tier a tenant selects (Startup, Standard or Business), as described on the pricing page.

## 3. Accounts and eligibility

You must provide accurate, current information and keep it up to date. You are responsible for safeguarding your credentials and for all activity under your account. We strongly recommend enabling multi-factor authentication, and we may require it for certain roles. Notify us promptly at through the Contact page of our website if you suspect unauthorized access. You must be at least 18 years old, or the age of majority where you live, to hold a tenant account.

## 4. Tenant applications and approval

Tenant accounts are subject to review. We may request business registration details, trademark or legitimacy evidence, and, for sellers of restricted-use or licensed products, licensing or regulatory documentation. We may approve, reject or place an application on hold at our discretion. Approval does not mean that we have verified every statement you made or that your products or activities are lawful.

## 5. Tenant obligations

As a tenant you agree that you will:

- operate your business and storefront in compliance with all laws that apply to you, your products and your customers;
- keep your catalog, prices, stock levels, labels, safety information and descriptions accurate and not misleading;
- fulfil orders, handle returns and provide customer support to your End Customers;
- honour your own warranties, return policies and consumer rights;
- maintain the licences, registrations and approvals needed to sell what you list; and
- provide us with the information we reasonably request to meet our own legal obligations.

## 6. End Customer relationship

Each sale is a contract between the tenant and the End Customer. AgroSphere is not the seller, is not a party to that contract and does not take title to, store, inspect or ship products. The tenant is solely responsible for product quality, fitness for use, delivery, warranty, refunds and customer support, except where the law provides otherwise. Platform support covers the platform itself, not the tenant's products or services.

**Seller and merchant of record.** For every sale made through a storefront, the tenant is the seller and the merchant of record. The tenant's name, contact details and, where required, tax or licence numbers are shown to End Customers on the storefront, at checkout and on receipts and invoices. AgroSphere is a software provider: it does not sell, resell, price, stock, inspect, ship or guarantee any product, and it does not set the tenant's prices, returns policy or delivery terms.

## 7. Licensed, restricted and regulated products

Agrochemicals and some seeds are regulated. Tenants are solely responsible for determining whether a product is restricted-use, licensed or otherwise regulated in each jurisdiction they sell into, and for complying with licensing, labelling, registration, storage, transport, age and buyer-eligibility rules. Restricted-use products may require an approved label document before they can be published, and we may require additional verification. We may remove listings, block sales or suspend a tenant where we reasonably believe regulatory requirements are not met. We do not provide legal or regulatory advice and our controls are not a substitute for your own compliance.

## 8. Fees, billing and taxes

Tenants pay the subscription fee for their chosen Plan, billed in advance on a recurring basis, and any transaction or application fee shown at sign-up or on the pricing page. Fees are stated exclusive of taxes unless noted. Subscriptions renew automatically until cancelled; cancellation takes effect at the end of the current billing period and fees already paid are non-refundable except where required by law. We may change fees on at least 30 days' notice; changes apply from the next billing period. If a payment fails, we may retry the charge, restrict features and, after a reasonable grace period, suspend the account. Tenants are responsible for determining, collecting where applicable, reporting and remitting all sales, VAT, GST and other taxes on their sales, and for any taxes on their subscription fees.

## 9. Payments and Stripe Connect

Payments from End Customers are processed by Stripe through Stripe Connect. To receive payouts, a tenant must complete Stripe onboarding and accept the Stripe Connected Account Agreement and Stripe's terms, which apply in addition to these Terms. Stripe, not AgroSphere, holds and transfers funds. We may deduct an application fee from each payment as disclosed to the tenant. We are not a bank or money transmitter and do not hold funds on behalf of tenants. Payouts may be delayed, reserved or withheld by Stripe or by us where required for fraud prevention, compliance, disputes or negative balances, and tenants are responsible for negative balances arising from their transactions.

## 10. Refunds, disputes and chargebacks

Refunds to End Customers are governed by the tenant's own policy and applicable law, and are issued by the tenant through the dashboard. Chargebacks and payment disputes are the tenant's responsibility, including the disputed amount, any dispute fees charged by Stripe and any related costs. Tenants must respond to dispute evidence requests promptly. Excessive refund, dispute or fraud rates may result in restrictions or suspension.

As between the tenant and AgroSphere, the tenant bears refunds, disputes, chargebacks, payment-processing fees and any negative balance on its payments. Stripe keeps its processing fee when a payment is refunded, and that fee stays with the tenant. Where Stripe permits, we may suspend a tenant, hold or withhold payouts, and recover amounts the tenant owes from future payouts or from the payment method on file for the subscription. We explain these points in plain language when a tenant is approved.

## 11. Acceptable use

You must not, and must not permit others to:

- use the platform for any unlawful, fraudulent, deceptive or harmful purpose;
- sell prohibited, counterfeit, stolen, banned or illegally imported goods, or goods that you are not licensed to sell;
- sell or advertise pesticides, fertilisers, seeds or other agricultural inputs that are banned or restricted in the place of sale or delivery, that are not registered where registration is required, that are past their expiry date, whose label or packaging has been altered or copied, or that you cannot lawfully hold or transport;
- sell restricted-use products to buyers who do not hold the licence or permit the law requires, or help a buyer avoid a quantity or licence limit;
- make false or unapproved claims about what a product does, its safety, its dose or its approvals;
- upload malware, or attempt to probe, scan, overload, disrupt or circumvent the security or tenant isolation of the platform;
- access data belonging to another tenant or user, or attempt to do so;
- scrape, resell, sublicense or reverse engineer the platform except as permitted by law;
- send spam or use the platform's messaging for unsolicited marketing;
- submit content that is unlawful, infringing, defamatory or harmful; or
- use the AI Features to generate or distribute misleading agronomic or product-safety claims.

Anyone can report a counterfeit, banned or unsafe product, or a store acting unlawfully, through the Report abuse page on our website. We review every report within 48 hours and may hide products, suspend a store or terminate an account, and we may inform the competent authorities where the law requires or allows.

## 12. AI features and advisory disclaimer

The AI chatbot and image diagnosis features provide automated, informational suggestions based on a knowledge base, third-party models and image analysis. They are advisory only and are not professional agronomic, agricultural, chemical-safety, veterinary, medical or legal advice. Outputs can be incomplete, inaccurate or unsuitable for your specific crop, region, soil, weather or regulatory setting. Always read and follow the product label and local regulations, and consult a qualified agronomist or extension officer before applying any product or making a significant decision. Product recommendations are suggestions drawn from a tenant's catalog and are not endorsements. As between AgroSphere and the tenant, the tenant is responsible for how it presents and relies on AI Features in its storefront, and, to the maximum extent permitted by law, we are not liable for decisions made or losses arising from reliance on AI outputs. Images and messages you submit to AI Features are processed by our AI sub-processors as described in the Privacy Policy and DPA. Do not submit images or text that you do not have the right to share.

## 13. Content and intellectual property

We and our licensors own the platform and all related intellectual property. We grant tenants a limited, non-exclusive, non-transferable, revocable right to use the platform during their subscription in accordance with these Terms. Tenants keep ownership of their Tenant Data, brand assets and uploaded content, and grant us a worldwide, non-exclusive licence to host, process, display, reproduce and transmit that content solely to operate, secure and improve the platform and provide the services to the tenant. Tenants confirm that they have the rights needed to upload their content and that it does not infringe third-party rights. If you give us feedback, we may use it without restriction or obligation to you. Trademarks of AgroSphere may not be used without our written permission.

## 14. Privacy and data protection

Our Privacy Policy explains how we handle personal data for our own purposes. For End Customer personal data processed on a tenant's behalf, the tenant is the controller and AgroSphere is the processor under the DPA, which forms part of these Terms for tenants. Each tenant is responsible for providing its own privacy notice to End Customers and for having a lawful basis for its processing.

## 15. Availability and service levels

We aim to keep the platform available and monitor it continuously. We publish current status and incident information on our public status page, and we post planned maintenance in advance where practicable. We do not guarantee uninterrupted or error-free service. Any uptime target published on the status page is an objective, not a warranty. Any service credit for sustained platform-level outages is as stated in a written Order Form or plan terms, if any, and is the sole remedy for downtime. Support response targets for each Plan are described on the pricing page and are targets, not guarantees. Outages of third-party providers (including payment, hosting, email and AI providers) and events outside our reasonable control are excluded.

## 16. Suspension and termination

You may cancel your subscription at any time from the dashboard or by contacting us. We may suspend or terminate access immediately, with notice where practicable, if you breach these Terms, if non-payment continues after a grace period, if required by law or by a payment or regulatory authority, if your use poses a security or legal risk, or if your account shows signs of fraud or abuse. We may also terminate for convenience on 30 days' written notice. Suspended storefronts may be taken offline. Fees already paid are not refunded except where required by law or where stated otherwise. Provisions that by their nature should survive termination will survive, including those on fees owed, intellectual property, disclaimers, liability, indemnity and governing law.

## 17. Data export and deletion after termination

When a tenant account is deleted, it enters a 30-day recovery window during which it can be restored by us on request. Before final deletion, affected End Customers are sent an email with a link to export their own order history and account data, and that export link remains available for 30 days. After the recovery window the tenant's data is permanently deleted from active systems, apart from records we must retain for legal, tax, accounting, fraud-prevention or dispute purposes. Backups are overwritten on their normal cycle. Tenants should export the data they need through the dashboard before requesting deletion. Further detail on retention is set out in the Privacy Policy and DPA.

## 18. Disclaimers

The platform is provided "as is" and "as available". To the maximum extent permitted by law, we disclaim all warranties, express or implied, including merchantability, fitness for a particular purpose, non-infringement, accuracy and uninterrupted operation. We make no warranty about any tenant's products, any third-party service, or any AI output. Nothing in these Terms excludes any warranty or right that cannot be excluded under applicable law.

## 19. Limitation of liability

To the maximum extent permitted by law: (a) AgroSphere will not be liable for any indirect, incidental, special, consequential, exemplary or punitive damages, or for loss of profits, revenue, goodwill, data or business opportunity, even if advised of the possibility; and (b) our total aggregate liability arising out of or relating to these Terms or the platform will not exceed the fees paid by the tenant to AgroSphere for the platform in the 12 months preceding the event giving rise to the claim. Nothing in these Terms limits liability that cannot be limited by law, including for fraud, wilful misconduct or death or personal injury caused by negligence.

## 20. Indemnity

Each tenant will defend and indemnify AgroSphere, its affiliates and personnel against third-party claims, losses, fines and reasonable costs (including legal fees) arising from: the tenant's products, listings, advertising and claims; the tenant's breach of these Terms or applicable law; the tenant's Tenant Data or content; or disputes between the tenant and its End Customers or regulators. We will give prompt notice of any claim, reasonable cooperation, and sole control of the defence to the tenant, except that we may participate with our own counsel at our own cost and the tenant may not settle a claim that imposes obligations on us without our consent.

## 21. Governing law and disputes

These Terms are governed by the laws of the jurisdiction in which AgroSphere is established, without regard to conflict-of-law rules. The competent courts of that jurisdiction have exclusive jurisdiction over disputes, subject to any mandatory consumer or other rights that cannot be waived under the law of your place of residence. The parties will first try in good faith to resolve any dispute informally by written notice.

## 22. Changes to these Terms

We may update these Terms from time to time. We will post the new version with its effective date and version number. For material changes, including changes to the allocation of AI-related liability, tax responsibility, support boundaries or service levels, we will email each tenant owner in advance of the effective date. Continued use after the effective date means you accept the updated Terms. If you do not agree, you may cancel before the effective date.

## 23. General

These Terms, together with the Privacy Policy, the DPA and any Order Form, are the entire agreement between you and us on their subject. If a provision is unenforceable, the rest remains in effect. Failure to enforce a right is not a waiver. You may not assign these Terms without our consent; we may assign them in connection with a merger, acquisition or sale of assets. Neither party is liable for delay caused by events beyond its reasonable control. Notices to you may be sent to your account email or posted in the dashboard.

## 24. Contact

Questions about these Terms: AgroSphere, through the Contact page of our website.
`;

export const PRIVACY_TEXT = `${NOTE("privacy policy")}This Privacy Policy explains how AgroSphere ("AgroSphere", "we", "us") collects, uses, shares and protects personal data when you visit our website, apply to become a tenant, or use the AgroSphere platform. It covers our own use of data as a controller. When a tenant's storefront collects data about its own customers, the tenant is the controller and we process that data on its behalf under our Data Processing Agreement; the tenant's own privacy notice applies to that processing.

## 1. Who we are

The controller for the data described here is AgroSphere. Contact: through the Contact page of our website.

## 2. Data we collect

- **Account data**: name, email address, phone number, password (stored only as a salted hash), role, profile details and, for tenants, business name, business category, registration and licence details, and staff accounts.
- **Order and payment data**: items, quantities, delivery details, order history, amounts, refunds and disputes. Card details are collected and held by Stripe; we receive tokens and limited details such as card brand and last four digits.
- **AI chat data**: the messages you send to the AI chatbot and its replies, linked to a session.
- **Diagnosis images and results**: crop photos you upload and the resulting diagnosis. Location and camera metadata (EXIF, including GPS coordinates) are stripped from images before they are processed or stored.
- **Device and usage data**: IP address, browser type, device identifiers, pages visited, timestamps and error diagnostics, collected through server logs and error monitoring.
- **Location you choose to share**: for example, a delivery address or an area used to find nearby field officers.
- **Communications**: messages you send through contact forms or support tickets, and transactional emails we send you.
- **Cookies and similar technologies**: see the Cookies section below.

## 3. How and why we use data

| Purpose | Examples | Legal basis (where GDPR or similar laws apply) |
|---|---|---|
| Provide the platform and your account | Sign-in, tenant onboarding, storefront operation | Performance of a contract |
| Process orders and payments | Checkout, payouts, refunds | Performance of a contract |
| AI features | Chatbot answers, image diagnosis, product recommendations | Performance of a contract; consent where required |
| Security, fraud prevention and abuse control | Rate limiting, audit logs, MFA | Legitimate interests; legal obligation |
| Service communications | Receipts, password resets, status and legal notices | Performance of a contract; legitimate interests |
| Support and enquiries | Replying to contact forms and tickets | Legitimate interests |
| Improve and monitor the platform | Error tracking, performance, aggregate analytics | Legitimate interests |
| Legal and regulatory compliance | Tax and accounting records, responding to authorities | Legal obligation |

We do not sell personal data and we do not use chat messages or diagnosis images to train our own models. Where we rely on consent, you can withdraw it at any time without affecting earlier processing.

## 4. Who we share data with

We share data with service providers (sub-processors) that help us run the platform, under written agreements, and with tenants where you transact with them. The providers we use are:

| Provider | Purpose |
|---|---|
| Stripe | Payment processing, payouts and tax calculation |
| Resend | Transactional email delivery |
| Cloudinary | Image storage and delivery |
| OpenAI | AI chatbot and language processing |
| Kindwise | Plant disease identification from images |
| Neon | Managed PostgreSQL database hosting |
| Vercel | Application hosting and delivery |
| Upstash | Rate limiting and caching (Redis) |
| Inngest | Background job processing |
| Sentry | Error monitoring and diagnostics |

We may also disclose data to comply with law or legal process, to protect rights and safety, to detect fraud, or in connection with a merger or sale of the business. Any change to this list is reflected on this page and, for tenants, handled under the DPA.

## 5. Tenants and storefront data

When you buy from or register on a tenant's storefront, the tenant receives your order, contact and delivery details and is responsible for how it uses them. Contact the tenant for questions about its handling of your data. We process that data only on the tenant's instructions, as described in the DPA.

## 6. Data retention

We keep personal data only as long as needed for the purposes above. Current schedules:

| Data | Retention |
|---|---|
| AI chat sessions and messages | 24 months from creation, then permanently deleted |
| Diagnosis requests and images | 24 months from creation; the image is then deleted and the record anonymized, keeping only non-identifying results for aggregate analytics |
| Audit logs and staff impersonation records | 7 years, then permanently deleted |
| Orders and order items | Kept for accounting, tax and dispute purposes; personal identifiers are removed when you request erasure and the law permits |
| Invoices, credit notes and tax records | Kept for the period tax and accounting law requires (commonly 6 to 7 years) even if you ask us to erase your account, limited to what the record legally needs; the rest of your personal data is erased |
| Sales records of regulated agricultural chemicals | Where the law requires a sales register (buyer, product, lot, quantity, date), the store keeps it for the legally required period even after an erasure request |
| Payment webhook deduplication records | 30 days |
| Incomplete tenant applications (drafts) | Deleted after 14 days of inactivity |
| Error and request logs | Up to 90 days |
| Deleted tenant accounts | 30-day recovery window, then permanent deletion |

Deletion of backups follows their normal rotation. We may keep data longer where required by law or to establish or defend legal claims.

## 7. International transfers

Our providers operate in several countries, so your data may be processed outside your country, including outside the European Economic Area or United Kingdom. Where required, we rely on appropriate safeguards such as Standard Contractual Clauses or an adequacy decision, and we require our providers to protect personal data to an equivalent standard.

## 8. Security

We use measures that are appropriate to the risk, including encryption in transit (TLS), row-level security that isolates each tenant's data in the database, hashed passwords, optional multi-factor authentication, role-based access control, rate limiting, and audit logging of sensitive actions. No system is completely secure, and we cannot guarantee absolute security. If a breach affects your personal data we will notify you and the relevant authorities as required by law.

## 9. Your rights

Depending on where you live, you may have the right to access, correct, delete, restrict or object to the processing of your personal data, to receive a portable copy, and to withdraw consent. You can view and update your details in your profile, export your order history and account data, and delete your account from your profile, which removes or anonymizes your personal data subject to the retention exceptions above. For requests about data held by a tenant, you may contact us and we will help route the request to the tenant. To exercise any right, email through the Contact page of our website. We may need to verify your identity. You may also complain to your local data protection authority.

## 10. Children

The platform is intended for businesses and adults. We do not knowingly collect personal data from children under 16. If you believe a child has provided us data, contact us and we will delete it.

## 11. Cookies

We use cookies and similar technologies that are strictly necessary to operate the platform, such as keeping you signed in, protecting forms against cross-site request forgery, remembering your cart and security checks. We also use limited functional cookies for preferences such as theme or draft progress. We set a first-party anonymous visitor identifier (a random code, kept for up to 365 days) so that your cart and preferences survive between visits and so that we can count visits without identifying you. We do not use third-party advertising or cross-site tracking cookies. Some features load services from providers that may receive your IP address and device details to work: Stripe (secure payment on the checkout page), Cloudflare Turnstile (bot protection on public forms) and our hosting and image providers. These providers are listed in section 4. You can control cookies in your browser, but blocking necessary cookies may stop parts of the platform from working.

## 12. Automated processing and AI

AI features generate suggestions automatically from the content you submit. They do not make legal or similarly significant decisions about you. Outputs are advisory and may be inaccurate. See the Terms of Service for the full AI disclaimer.

## 13. Changes to this policy

We may update this policy and will post the new version with its effective date. For material changes we will give additional notice, such as by email to account holders.

## 14. Contact

AgroSphere, through the Contact page of our website. Data protection enquiries: through the Contact page of our website.
`;

export const DPA_TEXT = `${NOTE("data processing agreement")}This Data Processing Agreement (the "DPA") forms part of the Terms of Service between AgroSphere ("AgroSphere", the "Processor") and each approved tenant (the "Tenant", the "Controller"). It applies when AgroSphere processes personal data on the Tenant's behalf through the platform. It is effective on the date the Tenant's application is accepted.

## 1. Definitions

"Personal Data", "Processing", "Controller", "Processor", "Data Subject" and "Personal Data Breach" have the meanings given in the GDPR or the equivalent applicable data protection law ("Data Protection Law"). "Customer Personal Data" means personal data of the Tenant's End Customers, staff and other individuals that the Processor processes on the Tenant's behalf. "Sub-processor" means a third party engaged by the Processor to process Customer Personal Data.

## 2. Roles of the parties

The Tenant is the Controller of Customer Personal Data and AgroSphere is its Processor. AgroSphere acts as an independent controller for its own account, billing, security and service-improvement data, as described in the Privacy Policy. Each party will comply with the Data Protection Law that applies to it.

## 3. Subject matter, duration and nature

- **Subject matter**: hosting and operating the Tenant's storefront, orders, customer accounts, AI chat and diagnosis features, notifications and related platform services.
- **Duration**: for as long as the Tenant uses the platform, plus the deletion period in section 12.
- **Nature and purpose**: storage, retrieval, transmission, display, analysis (including AI processing requested by the Tenant's customers) and deletion, solely to provide the platform.
- **Types of Personal Data**: names, email addresses, phone numbers, delivery addresses, order history, account credentials, chat messages, crop images and diagnosis results, and technical data such as IP address.
- **Categories of Data Subjects**: the Tenant's customers (including farmers), its staff and contacts, and visitors to its storefront.

## 4. Processing on instructions

The Processor will process Customer Personal Data only on the Tenant's documented instructions, which are the Terms of Service, this DPA, the Tenant's configuration and use of the platform, and any further reasonable written instructions. The Processor will tell the Tenant if it believes an instruction infringes Data Protection Law, and may process data where required by law, informing the Tenant unless prohibited. The Tenant is responsible for the lawfulness of its instructions and for having a lawful basis and giving appropriate notices to Data Subjects.

## 5. Confidentiality

The Processor ensures that persons authorized to process Customer Personal Data are bound by confidentiality obligations, receive suitable training, and have access only as needed for their role. Platform staff access to a Tenant's data is limited to support and security needs, and impersonation of a tenant session is restricted to authorized roles and recorded in the audit log.

## 6. Security measures

The Processor maintains technical and organizational measures appropriate to the risk, including:

- logical isolation of each tenant's data using database row-level security, enforced at the database layer;
- encryption of data in transit using TLS, and encryption of selected sensitive secrets at the application layer;
- hashed and salted password storage, optional multi-factor authentication, and session protections such as cross-site request forgery controls;
- role-based access control with least-privilege access for tenant staff and platform staff;
- an audit log of sensitive actions, including staff impersonation, retained for 7 years;
- rate limiting and abuse controls on public and authenticated endpoints;
- removal of location and camera metadata (EXIF and GPS) from uploaded diagnosis images;
- error monitoring, structured logging and automated data retention enforcement;
- database backups and a documented incident response process.

These measures may be updated, provided the overall level of protection is not materially reduced. The Processor does not make any claim of third-party security certification in this DPA.

## 7. Sub-processors

The Tenant gives general authorization for the Processor to engage the following Sub-processors:

| Sub-processor | Function |
|---|---|
| Stripe | Payment processing, payouts, tax calculation |
| Resend | Transactional email |
| Cloudinary | Image hosting |
| OpenAI | AI chatbot and language processing |
| Kindwise | Plant disease identification |
| Neon | Database hosting |
| Vercel | Application hosting |
| Upstash | Rate limiting and caching |
| Inngest | Background jobs |
| Sentry | Error monitoring |

The Processor will bind each Sub-processor to data protection obligations no less protective than this DPA and remains responsible for their performance. The Processor will give the Tenant at least 30 days' notice of any addition or replacement of a Sub-processor, by email to the tenant owner or by an update to this page. The Tenant may object on reasonable data protection grounds within that period; if the parties cannot resolve the objection, the Tenant may terminate the affected services and receive a pro-rata refund of prepaid fees for the unused period.

## 8. International transfers

Where Customer Personal Data is transferred outside the EEA, UK or other region with transfer restrictions, the Processor will ensure an appropriate transfer mechanism applies, such as Standard Contractual Clauses, which are incorporated by reference where required, or an adequacy decision.

## 9. Assistance with Data Subject requests and compliance

The Processor will promptly forward to the Tenant any request received directly from a Data Subject relating to Customer Personal Data, and will not respond except to redirect the individual. Taking into account the nature of the processing, the Processor will provide reasonable assistance with Data Subject requests (access, correction, export, erasure) through platform tools such as customer account export and deletion, and with data protection impact assessments and prior consultations, at the Tenant's request. Additional assistance beyond platform tools may be charged at reasonable rates.

## 10. Personal Data Breach

The Processor will notify the Tenant without undue delay, and in any event within 72 hours, after becoming aware of a Personal Data Breach affecting Customer Personal Data. The notice will describe, to the extent known, the nature of the breach, categories and approximate numbers affected, likely consequences and measures taken or proposed. The Processor will take reasonable steps to contain and remediate the breach and cooperate with the Tenant's notification obligations. Notification is not an admission of fault.

## 11. Data retention

Customer Personal Data is retained according to the schedule in the Privacy Policy, including AI chat history for 24 months, diagnosis images for 24 months (after which the record is anonymized), and audit and impersonation records for 7 years. Orders are retained for the Tenant's accounting and legal needs, with personal identifiers removed on a valid erasure request where permitted. The Tenant may delete data through the platform.

## 12. Deletion and return

On termination or deletion of the Tenant account, the Tenant has a 30-day recovery window. Affected End Customers are given a 30-day link to export their own data. After this period, the Processor will delete Customer Personal Data from active systems, and from backups on their normal rotation, except where law requires retention. Before termination the Tenant may export its data through the dashboard. On written request, the Processor will confirm deletion.

## 13. Audits

The Processor will make available information reasonably necessary to demonstrate compliance with this DPA and Article 28 of the GDPR, including responses to reasonable security questionnaires. If this is not sufficient, the Tenant may, no more than once a year and on 30 days' written notice, conduct or appoint an independent auditor bound by confidentiality to audit relevant records and controls, during business hours, without disrupting operations or accessing other tenants' data. The Tenant bears the costs of any audit.

## 14. Tenant responsibilities

The Tenant will use the platform in line with Data Protection Law, provide required notices and obtain required consents from Data Subjects, keep its staff accounts secure, and promptly tell the Processor if it needs to restrict or correct processing.

## 15. Liability

Each party's liability under this DPA is subject to the limitations and exclusions in the Terms of Service. Nothing limits liability that cannot be limited by law or a Data Subject's rights against a Controller or Processor under Data Protection Law.

## 16. Term, precedence and governing law

This DPA remains in force while the Processor processes Customer Personal Data. If it conflicts with the Terms of Service on the processing of personal data, this DPA prevails. It is governed by the law stated in the Terms of Service, unless Data Protection Law or Standard Contractual Clauses require otherwise.

## 17. Contact

Processor: AgroSphere. Data protection enquiries: through the Contact page of our website.
`;

export const LEGAL_DEFAULTS = { terms: TERMS_TEXT, privacy: PRIVACY_TEXT, dpa: DPA_TEXT } as const;
