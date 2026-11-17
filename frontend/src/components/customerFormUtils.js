export function emptyCustomerForm() {
  return {
    name: '',
    mobile: '',
    gst_no: '',
    email: '',
    address: '',
    status: '',
  }
}

export function customerToForm(customer) {
  return {
    name: customer.name,
    mobile: customer.mobile,
    gst_no: customer.gst_no,
    email: customer.email,
    address: customer.address,
    status: String(customer.status),
  }
}

export function validateCustomerForm(values, { includeStatus = false } = {}) {
  if (!values.name.trim()) return 'Customer name is required.'
  if (values.name.length > 250) return 'Customer name must not exceed 250 characters.'
  if (!values.mobile.trim()) return 'Mobile number is required.'
  if (values.mobile.length > 250) return 'Mobile number must not exceed 250 characters.'
  for (const field of ['gst_no', 'email']) {
    if (values[field].length > 250) {
      return `${field === 'gst_no' ? 'GST number' : 'Email address'} must not exceed 250 characters.`
    }
  }
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
    return 'Enter a valid email address or leave this field blank.'
  }
  if (
    includeStatus &&
    (!/^-?\d+$/.test(values.status) ||
      Number(values.status) < -128 ||
      Number(values.status) > 127)
  ) {
    return 'Status must be an integer from -128 to 127.'
  }
  return ''
}
