import { amountParamsSchema, patchAmountSchema } from '~~/shared/utils/validation'
import { updateAmount } from '~~/server/utils/costs'

export default defineEventHandler(async (event) => {
    const { id, month } = await getValidatedRouterParams(event, amountParamsSchema.parse)
    const body = await readValidatedBody(event, patchAmountSchema.parse)
    const updated = await updateAmount(id, month, body)
    if (!updated) {
        throw createError({ statusCode: 404, statusMessage: 'Not found' })
    }
    return updated
})
