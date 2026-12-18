'use client'
import type { FormFieldBlock, Form as FormType } from '@payloadcms/plugin-form-builder/types'

import { useRouter } from 'next/navigation'
import React, { useCallback, useEffect, useState } from 'react'
import Script from 'next/script'
import { useForm, FormProvider } from 'react-hook-form'
import RichText from '@/components/RichText'
import type { DefaultTypedEditorState } from '@payloadcms/richtext-lexical'
import { Button } from '@/components/Button'

import { fields } from './fields'

const RECAPTCHA_SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY

declare global {
  interface Window {
    grecaptcha?: {
      ready: (cb: () => void) => void
      execute: (siteKey: string, opts: { action: string }) => Promise<string>
    }
  }
}

const getRecaptchaToken = (): Promise<string> =>
  new Promise((resolve, reject) => {
    const g = window.grecaptcha
    if (!RECAPTCHA_SITE_KEY || !g) return reject(new Error('reCAPTCHA not loaded'))
    g.ready(() => {
      g.execute(RECAPTCHA_SITE_KEY, { action: 'form_submit' }).then(resolve, reject)
    })
  })

export type FormBlockType = {
  blockName?: string
  blockType?: 'formBlock'
  enableIntro: boolean
  form: FormType
  introContent?: DefaultTypedEditorState
}

export const FormBlock: React.FC<
  {
    id?: string
  } & FormBlockType
> = (props) => {
  const {
    enableIntro,
    form: formFromProps,
    form: { id: formID, confirmationMessage, confirmationType, redirect, submitButtonLabel } = {},
    introContent,
  } = props

  const formMethods = useForm({
    defaultValues: formFromProps.fields,
  })
  const {
    control,
    formState: { errors },
    handleSubmit,
    register,
  } = formMethods

  const [isLoading, setIsLoading] = useState(false)
  const [hasSubmitted, setHasSubmitted] = useState<boolean>()
  const [error, setError] = useState<{ message: string; status?: string } | undefined>()
  const router = useRouter()
  const [mountedAt, setMountedAt] = useState(0)
  useEffect(() => setMountedAt(Date.now()), [])

  const onSubmit = useCallback(
    (data: FormFieldBlock[]) => {
      let loadingTimerID: ReturnType<typeof setTimeout>
      const submitForm = async () => {
        setError(undefined)

        // Honeypot: real users never see/fill this field. Pretend success to bots.
        // Also treat submissions faster than 2s after page load as bots.
        const { _hp, ...cleanData } = data as unknown as Record<string, unknown>
        if (_hp || Date.now() - mountedAt < 2000) {
          setHasSubmitted(true)
          return
        }

        const dataToSend = Object.entries(cleanData).map(([name, value]) => ({
          field: name,
          value,
        }))

        // delay loading indicator by 1s
        loadingTimerID = setTimeout(() => {
          setIsLoading(true)
        }, 1000)

        try {
          const recaptchaToken = await getRecaptchaToken().catch(() => '')

          const req = await fetch(`${window.location.origin}/api/form-submissions`, {
            body: JSON.stringify({
              form: formID,
              submissionData: dataToSend,
            }),
            headers: {
              'Content-Type': 'application/json',
              ...(recaptchaToken ? { 'x-recaptcha-token': recaptchaToken } : {}),
            },
            method: 'POST',
          })

          const res = await req.json()

          clearTimeout(loadingTimerID)

          if (req.status >= 400) {
            setIsLoading(false)

            setError({
              message: res.errors?.[0]?.message || 'Internal Server Error',
              status: res.status,
            })

            return
          }

          setIsLoading(false)
          setHasSubmitted(true)

          if (confirmationType === 'redirect' && redirect) {
            const { url } = redirect

            const redirectUrl = url

            if (redirectUrl) router.push(redirectUrl)
          }
        } catch (err) {
          console.warn(err)
          setIsLoading(false)
          setError({
            message: 'Something went wrong.',
          })
        }
      }

      void submitForm()
    },
    [router, formID, redirect, confirmationType, mountedAt],
  )

  return (
    <div className="formBlock">
      {RECAPTCHA_SITE_KEY && (
        <Script
          src={`https://www.google.com/recaptcha/api.js?render=${RECAPTCHA_SITE_KEY}`}
          strategy="lazyOnload"
        />
      )}
      {enableIntro && introContent && !hasSubmitted && (
        <RichText className="formBlock__intro" data={introContent} enableGutter={false} />
      )}
      <div className="formBlock__panel">
        <FormProvider {...formMethods}>
          {!isLoading && hasSubmitted && confirmationType === 'message' && (
            <RichText className="formBlock__confirmation" data={confirmationMessage} />
          )}
          {isLoading && !hasSubmitted && (
            <p className="formBlock__status">Loading, please wait...</p>
          )}
          {error && (
            <div className="formBlock__status formBlock__status--error">{`${error.status || '500'}: ${error.message || ''}`}</div>
          )}
          {!hasSubmitted && (
            <form className="formBlock__form" id={formID} onSubmit={handleSubmit(onSubmit)}>
              <div className="formBlock__fields">
                {formFromProps &&
                  formFromProps.fields &&
                  formFromProps.fields?.map((field, index) => {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    const Field: React.FC<any> = fields?.[field.blockType as keyof typeof fields]
                    if (Field) {
                      return (
                        <Field
                          form={formFromProps}
                          className="formBlock__field"
                          key={index}
                          {...field}
                          {...formMethods}
                          control={control}
                          errors={errors}
                          register={register}
                        />
                      )
                    }
                    return null
                  })}
              </div>

              {/* Honeypot */}
              <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px' }}>
                <label>
                  Leave this field empty
                  <input type="text" tabIndex={-1} autoComplete="off" {...(register as unknown as (name: string) => object)('_hp')} />
                </label>
              </div>

              <Button form={formID} type="submit" className="btn btn--primary formBlock__submit">
                {submitButtonLabel}
              </Button>
            </form>
          )}
        </FormProvider>
      </div>
    </div>
  )
}
