import { cn } from '../../utils/cn'
import type { ButtonHTMLAttributes } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
}

const variants = {
  primary: 'bg-primary text-white hover:bg-primary/80 active:scale-95',
  secondary: 'bg-surface text-text border border-white/10 hover:bg-white/10 active:scale-95',
  danger: 'bg-danger text-white hover:bg-danger/80 active:scale-95',
  ghost: 'bg-transparent text-text-muted hover:text-text active:scale-95',
}

const sizes = {
  sm: 'px-3 py-1.5 text-sm rounded-lg',
  md: 'px-5 py-2.5 text-base rounded-xl',
  lg: 'px-8 py-4 text-lg rounded-2xl font-bold',
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(
        'transition-all duration-150 font-medium',
        variants[variant],
        sizes[size],
        props.disabled && 'opacity-40 pointer-events-none',
        className
      )}
      {...props}
    />
  )
}
