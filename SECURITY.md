# Security Policy

## Security at PRIM

The security of PRIM, its users, contributors, and infrastructure is a priority. We take vulnerability reports seriously and encourage responsible security research and disclosure.

## Supported Versions

Security updates are prioritized for the latest actively maintained version of PRIM.

| Version | Security Support |
|---|---|
| Latest release | Supported |
| Older releases | Not guaranteed |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub Issues or public Discussions.**

If you discover a potential security vulnerability, please report it privately through GitHub's **Report a vulnerability** feature in the repository's Security tab, if enabled.

Your report should include:

- A clear description of the vulnerability.
- The affected component, file, or version.
- Steps to reproduce the issue.
- Potential security impact.
- Proof of concept, screenshots, or logs when safe and relevant.
- Any suggested mitigation or remediation.

Please avoid including real user credentials, private keys, personal information, or other sensitive data.

## Responsible Disclosure

We ask security researchers to:

1. Give maintainers reasonable time to investigate and address reported vulnerabilities.
2. Avoid accessing, modifying, or deleting data belonging to others.
3. Avoid service disruption, denial-of-service testing, or destructive actions.
4. Avoid exploiting vulnerabilities beyond what is necessary to demonstrate the issue.
5. Keep vulnerability details private until coordinated disclosure is agreed upon.
6. Comply with applicable laws and regulations.

## Scope

Security reports may concern:

- Authentication and authorization.
- Access-control weaknesses.
- Remote code execution.
- Injection vulnerabilities.
- Cross-site scripting (XSS).
- Cross-site request forgery (CSRF).
- Server-side request forgery (SSRF).
- Sensitive information exposure.
- Dependency and supply-chain vulnerabilities.
- Insecure API endpoints.
- Infrastructure and configuration weaknesses.
- Other vulnerabilities that could compromise PRIM or its users.

## Out of Scope

The following are generally not considered security vulnerabilities without evidence of meaningful security impact:

- General feature requests.
- Cosmetic interface problems.
- Reports based solely on automated scanner output.
- Social engineering attacks against maintainers or users.
- Denial-of-service testing against live infrastructure.
- Issues in third-party services outside PRIM's control.

## Vulnerability Handling

Reported vulnerabilities will be reviewed by maintainers.

The handling process may include:

1. Initial assessment and validation.
2. Determination of severity and affected components.
3. Development of a fix or mitigation.
4. Testing and verification.
5. Release of security improvements.
6. Coordinated public disclosure when appropriate.

Response and remediation timelines depend on severity, complexity, and available resources. A specific response time is not guaranteed.

## Security Updates

Security fixes and relevant announcements will be published through the project's official GitHub repository and release channels.

Users are encouraged to keep their installations and dependencies updated.

## Acknowledgments

We appreciate responsible security researchers and contributors who help make PRIM safer.

Security reports will be acknowledged publicly only with the reporter's permission.

---

**PRIM Security Team**

Building securely. Improving continuously. Protecting the community.
