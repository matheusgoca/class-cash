import type { Config } from "tailwindcss";

export default {
	darkMode: ["class"],
	content: [
		"./pages/**/*.{ts,tsx}",
		"./components/**/*.{ts,tsx}",
		"./app/**/*.{ts,tsx}",
		"./src/**/*.{ts,tsx}",
	],
	prefix: "",
	theme: {
		container: {
			center: true,
			padding: '2rem',
			screens: {
				'2xl': '1400px'
			}
		},
		extend: {
			colors: {
				border: 'hsl(var(--border))',
				input: 'hsl(var(--input))',
				ring: 'hsl(var(--ring))',
				background: 'hsl(var(--background))',
				foreground: 'hsl(var(--foreground))',
				primary: {
					DEFAULT: 'hsl(var(--primary))',
					foreground: 'hsl(var(--primary-foreground))'
				},
				secondary: {
					DEFAULT: 'hsl(var(--secondary))',
					foreground: 'hsl(var(--secondary-foreground))'
				},
				destructive: {
					DEFAULT: 'hsl(var(--destructive))',
					foreground: 'hsl(var(--destructive-foreground))'
				},
				muted: {
					DEFAULT: 'hsl(var(--muted))',
					foreground: 'hsl(var(--muted-foreground))'
				},
				accent: {
					DEFAULT: 'hsl(var(--accent))',
					foreground: 'hsl(var(--accent-foreground))'
				},
				'brand-accent': {
					DEFAULT: 'hsl(var(--brand-accent))',
					foreground: 'hsl(var(--brand-accent-foreground))'
				},
				popover: {
					DEFAULT: 'hsl(var(--popover))',
					foreground: 'hsl(var(--popover-foreground))'
				},
				card: {
					DEFAULT: 'hsl(var(--card))',
					foreground: 'hsl(var(--card-foreground))'
				},
				sidebar: {
					DEFAULT: 'hsl(var(--sidebar-background))',
					foreground: 'hsl(var(--sidebar-foreground))',
					primary: 'hsl(var(--sidebar-primary))',
					'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
					accent: 'hsl(var(--sidebar-accent))',
					'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
					border: 'hsl(var(--sidebar-border))',
					ring: 'hsl(var(--sidebar-ring))'
				},
				success: {
					DEFAULT: 'hsl(var(--success))',
					foreground: 'hsl(var(--success-foreground))',
					light: 'hsl(var(--success-light))'
				},
				warning: {
					DEFAULT: 'hsl(var(--warning))',
					foreground: 'hsl(var(--warning-foreground))',
					light: 'hsl(var(--warning-light))'
				},
				danger: {
					DEFAULT: 'hsl(var(--danger))',
					foreground: 'hsl(var(--danger-foreground))',
					light: 'hsl(var(--danger-light))'
				},
				pending: {
					DEFAULT: 'hsl(var(--pending))',
					light: 'hsl(var(--pending-light))'
				},
				paid: {
					DEFAULT: 'hsl(var(--paid))',
					light: 'hsl(var(--paid-light))'
				},
				overdue: {
					DEFAULT: 'hsl(var(--overdue))',
					light: 'hsl(var(--overdue-light))'
				},
				status: {
					previsto: 'hsl(var(--status-previsto))',
					pago: 'hsl(var(--status-pago))',
					'a-vencer': 'hsl(var(--status-a-vencer))',
					atraso: 'hsl(var(--status-atraso))',
					atencao: 'hsl(var(--status-atencao))'
				},
				kpi: {
					border: 'hsl(var(--kpi-border))',
					label: 'hsl(var(--kpi-label))',
					value: 'hsl(var(--kpi-value))'
				},
				tone: {
					alerta: 'hsl(var(--tone-alerta))',
					positivo: 'hsl(var(--tone-positivo))',
					hoje: 'hsl(var(--tone-hoje))'
				},
				chip: {
					andamento: 'hsl(var(--chip-andamento))',
					neutro: 'hsl(var(--chip-neutro))',
					hoje: 'hsl(var(--chip-hoje))'
				},
				progresso: {
					trilho: 'hsl(var(--progresso-trilho))',
					barra: 'hsl(var(--progresso-barra))'
				},
				selo: {
					'atrasada': {
						DEFAULT: 'hsl(var(--selo-atrasada))',
						texto: 'hsl(var(--selo-atrasada-texto))'
					},
					'a-vencer': {
						DEFAULT: 'hsl(var(--selo-a-vencer))',
						texto: 'hsl(var(--selo-a-vencer-texto))'
					},
					'paga': {
						DEFAULT: 'hsl(var(--selo-paga))',
						texto: 'hsl(var(--selo-paga-texto))'
					},
					'renegociada': {
						DEFAULT: 'hsl(var(--selo-renegociada))',
						texto: 'hsl(var(--selo-renegociada-texto))'
					},
					'bolsa': {
						DEFAULT: 'hsl(var(--selo-bolsa))',
						texto: 'hsl(var(--selo-bolsa-texto))'
					},
					'atencao': {
						DEFAULT: 'hsl(var(--selo-atencao))',
						texto: 'hsl(var(--selo-atencao-texto))'
					},
					'neutro': {
						DEFAULT: 'hsl(var(--selo-neutro))',
						texto: 'hsl(var(--selo-neutro-texto))'
					}
				},
				'acao-renegociar': {
					DEFAULT: 'hsl(var(--acao-renegociar))',
					hover: 'hsl(var(--acao-renegociar-hover))',
					foreground: 'hsl(var(--acao-renegociar-foreground))'
				}
			},
			backgroundImage: {
				'gradient-primary': 'var(--gradient-primary)',
				'gradient-success': 'var(--gradient-success)',
				'gradient-warning': 'var(--gradient-warning)',
				'gradient-danger': 'var(--gradient-danger)'
			},
			borderRadius: {
				lg: 'var(--radius)',
				md: 'calc(var(--radius) - 2px)',
				sm: 'calc(var(--radius) - 4px)'
			},
			keyframes: {
				'accordion-down': {
					from: {
						height: '0'
					},
					to: {
						height: 'var(--radix-accordion-content-height)'
					}
				},
				'accordion-up': {
					from: {
						height: 'var(--radix-accordion-content-height)'
					},
					to: {
						height: '0'
					}
				}
			},
			animation: {
				'accordion-down': 'accordion-down 0.2s ease-out',
				'accordion-up': 'accordion-up 0.2s ease-out'
			}
		}
	},
	plugins: [require("tailwindcss-animate")],
} satisfies Config;
